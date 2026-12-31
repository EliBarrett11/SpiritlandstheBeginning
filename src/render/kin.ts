import * as shared from './sharedUniforms';
import * as THREE from 'three/webgpu';
import { rowClip, type Row } from './rowing';
import { getFile } from './getFile';
import * as tsl from 'three/tsl';
import { loadTerrainTextures, type TerrainTextures } from './terrainTextures';
import { decodeBC3 } from './bcDecode';
import { CUTOUT_LAYER } from './trees';
import { SHADOW_LAYER, TRIBE_DYES, TRIBE_LIGHT } from './buildings';
import { FIRE_SHADOW_LAYER } from './fireLight';
import { HAIR_TONES, kinLook, SKIN_TONES, type KinLook } from './kinLook';
import { R } from './terrainMath';
import { applyLayers, applyLook, blendPose, legacyBlendPose, halfToFloat, linkRatios, qmul, qrot, skeleton, type KinAnim, type Layers, type Q4, type Skeleton, type V3 } from './kinPose';
import type { FireSource } from './fireLight';
import { ERRAND_FIRE } from '../sim/scouting';
import { ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER, ROLE_WANDERER } from '../sim/units';
import { footShift, gaitOf, hipDrop, newLean, onFeet, SLOPE_MAX, stepLean, type Lean } from './stride';
import { poseCut } from './deadBlend';
import { CHEER_S, deadS, GRIEF_S, MOVED_M, remains } from './passing';
import { WISP_S, type Wisp } from './passingFx';
import { breakWorship, facesHer, followsTribe, kneels, leavesIn, mayWorship, newWorship, PRAY_S, stepWorship, WORSHIP_ALARM_M, WORSHIP_END_M, WORSHIP_M, worshipPose, type Worship } from './worship';
import { sway } from './tranceRun';
import type { HeadPose } from './tranceFx';
import { LAND } from '../sim/spells';
import { BREATHLESS_S, GUARD_HOLD_S, GUARD_M, lookTurn, looksAbout, newRest, restBlend, stepRest, type RestState } from './rest';
import { ACT_EVENING, EVE_DANCE, EVE_INSIDE, EVE_SEAT } from '../sim/units';
import { DRILL_PRACTICE, DRILL_SIT, DUMMY_KIN, HIT_FIRE, isWarrior, ORDER_ATTACK, type Dummy } from '../sim/units';
import { SKY_RULES } from '../sim/skystone';
import { ALIVE, DEAD, DO_BUILD, DO_CHOP, DO_DANCE, DO_FIGHT, DO_FLEE, DO_GATHER, DO_HUNT, DO_LEVEL, DO_PRAY, DO_SIT, DOWN, DROWNED, FLYING, ORDER_ACT, ORDER_BUILD, ORDER_CHOP, ORDER_GATHER, REACT_BLOCK, type Unit } from '../sim/units';
import { drawFall, drivenBy, fallsAgain, poseOf, startFall, stepFall, type Fall, type FallWhy } from './fall';
import { faceDown, mixPoses, movePose, ragdollPose, startRagdoll, stepRagdoll, type Ragdoll } from './kinRagdoll';
import { chopPlacement, lowPoints, propTip, tipTrack, type Placement } from './kinProps';
import { KinFx } from './kinFx';
import { FireFx } from './fire';
import { SPHERE_UNITS } from '../sim/cube';
import { COMBAT, ECONOMY, WAR } from '../sim/economy';
import { seedU } from './kinLook';
import { NEAR_M, NEAR_MAX, FADE_M, GREY_HAIR, SPIRIT_SCALE, type PeopleItem, type PeopleView, type Posed, type Sex } from './people';
import type { Fighter, Fighters } from './callerFight';
import { BLOW_S, CAST_S, FIGHT_STAND, SHIELD_FRONT, STRIKES, blowOf, fightGait, hurtBy, lowBlow } from './brawl';
import { nudgeTumble } from './tumble';
import { BRISK_FROM, GAITS, NOMAD_DOWN_S, PEOPLE_ROLES, chopTime, clipSeconds, coughsFor, contactFrame, frameAt, livelier, logClipStart, logRestFrame, mapClip, outfitOf, punchStart, shadeLook, STAND_OF, type ClipContext } from './peopleClips';
import { steppingVeil, type Stepping } from './stepFx';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
/** Step 10b: Kin-dummies are drawn as people with ids at and below this. */
export const DUMMY_ID0 = -1000;
const {
  abs, atan, attribute, fwidth, clamp, cross, dFdx, dFdy, dot, float, floor, Fn, fract, int, interleavedGradientNoise, inverseSqrt, ivec2,
  cameraPosition, cos, length, max, min, mix, normalize, screenCoordinate, sin, smoothstep, step, texture, textureLoad, transformNormalToView, uniform,
  uniformArray, varying, vec2, vec3, vec4, storage, instanceIndex, If,
} = tsl as any;
const { fixedArray } = shared as any;

// ---------------------------------------------------------------- assets

export interface KinManifest {
  floatsPerVertex: number;
  kinds: Record<string, number>;
  bones: { name: string; parent: number }[];
  fps: number;
  framesPerBody: number;
  clips: { name: string; kind: string; loop: boolean; frames: number; rows: number; start: number; speed: number; speeds: number[]; contacts: string; source: string }[];
  bodies: { name: string; man: boolean; height: number; age: number; head: number[][]; crown: number[]; eyes: number[]; handTip: number[][]; lods: { vOff: number; vCount: number; iOff: number; iCount: number }[] }[];
  layout: Record<'vertices' | 'bones' | 'indices' | 'anim', { offset: number; bytes: number }>;
  hairStyles: string[];
  beardBase: number;
  carryStyle: number;
  /** Step 7c: hand props and the belt axe (tips: where each prop's working end is, rest space, per body). */
  propStyles: { axe: number; club: number; stick: number; beltAxe: number };
  accStyles?: { pouch: number; necklace: number; fur: number };
}

interface FaceManifest {
  size: number;
  layers: number;
  eyeV: number;
  eyeHalf: number;
  files: Record<'colour' | 'shape', { file: string; levels: { size: number; offset: number; bytesPerLayer: number }[] }>;
}

interface CardManifest {
  cardSize: number;
  cards: { name: string; layer: number; avgLinear: number[] }[];
  files: { colour: { file: string; layers: number; size: number; levels: { size: number; offset: number; bytesPerLayer: number }[] } };
}

export interface KinAssets {
  manifest: KinManifest;
  vertices: Float32Array;
  bones: Uint8Array;
  indices: Uint16Array;
  /** Half floats as stored: [body][row][bone][q xyzw, t xyz, 0]. */
  animHalf: Uint16Array;
  tiles: TerrainTextures;
  cards: THREE.Texture;
  cardManifest: CardManifest;
  /** Step 7b2: per body a face (tools/faceTextures.mjs): colour = detail ratio / 2 + mask, shape = normal xy + AO. */
  faces: THREE.Texture;
  faceShape: THREE.Texture;
  /** Step 7c: WebGPU builds the crowd poses in a compute pass (the WebGL2 fallback has no compute: the old blend). */
  gpuPose: boolean;
  faceManifest: FaceManifest;
}

/** A BC3 array texture (or, without BC support, its top level decoded and mipmapped on the GPU). */
function bc3Array(data: Uint8Array, info: FaceManifest['files']['colour'], size: number, layers: number, bc: boolean): THREE.Texture {
  let t: THREE.Texture;
  if (bc) {
    const mipmaps = info.levels.map((l) => ({ data: data.subarray(l.offset, l.offset + l.bytesPerLayer * layers), width: l.size, height: l.size }));
    t = new THREE.CompressedArrayTexture(mipmaps as unknown as ImageData[], size, size, layers, THREE.RGBA_S3TC_DXT5_Format);
  } else {
    const l = info.levels[0];
    const out = new Uint8Array(l.size * l.size * 4 * layers);
    for (let i = 0; i < layers; i++) decodeBC3(data.subarray(l.offset + i * l.bytesPerLayer, l.offset + (i + 1) * l.bytesPerLayer), l.size, l.size, out.subarray(i * l.size * l.size * 4, (i + 1) * l.size * l.size * 4));
    t = new THREE.DataArrayTexture(out, l.size, l.size, layers);
    t.generateMipmaps = true;
  }
  return t;
}

export async function loadKin(renderer: THREE.WebGPURenderer, software: boolean): Promise<KinAssets> {
  const base = import.meta.env.BASE_URL;
  const [manifest, bin, tiles, cardManifest, faceManifest] = await Promise.all([
    getFile(`${base}units/kin.json`).then((r) => r.json() as Promise<KinManifest>),
    getFile(`${base}units/kin.bin`).then((r) => r.arrayBuffer()),
    loadTerrainTextures(renderer, software, 'unit'),
    getFile(`${base}textures/unitcards.json`).then((r) => r.json() as Promise<CardManifest>),
    getFile(`${base}textures/faces.json`).then((r) => r.json() as Promise<FaceManifest>),
  ]);
  const faceData = await Promise.all((['colour', 'shape'] as const).map(async (k) => new Uint8Array(await (await getFile(`${base}textures/${faceManifest.files[k].file}`)).arrayBuffer())));
  const L = manifest.layout;
  const info = cardManifest.files.colour;
  const data = new Uint8Array(await (await getFile(`${base}textures/${info.file}`)).arrayBuffer());
  const bc = (renderer.backend as unknown as { isWebGPUBackend?: boolean }).isWebGPUBackend === true && renderer.hasFeature('texture-compression-bc');
  let cards: THREE.Texture;
  if (bc) {
    const mipmaps = info.levels.map((l) => ({ data: data.subarray(l.offset, l.offset + l.bytesPerLayer * info.layers), width: l.size, height: l.size }));
    cards = new THREE.CompressedArrayTexture(mipmaps as unknown as ImageData[], info.size, info.size, info.layers, THREE.RGBA_S3TC_DXT5_Format);
  } else {
    const l = info.levels[0];
    const out = new Uint8Array(l.size * l.size * 4 * info.layers);
    for (let i = 0; i < info.layers; i++) decodeBC3(data.subarray(l.offset + i * l.bytesPerLayer, l.offset + (i + 1) * l.bytesPerLayer), l.size, l.size, out.subarray(i * l.size * l.size * 4, (i + 1) * l.size * l.size * 4));
    cards = new THREE.DataArrayTexture(out, l.size, l.size, info.layers);
    cards.generateMipmaps = true;
  }
  cards.colorSpace = THREE.SRGBColorSpace;
  cards.wrapS = cards.wrapT = THREE.ClampToEdgeWrapping;
  cards.magFilter = THREE.LinearFilter;
  cards.minFilter = THREE.LinearMipmapLinearFilter;
  cards.anisotropy = software ? 1 : 8;
  cards.needsUpdate = true;
  cards.name = 'unitcards-colour';
  const [faces, faceShape] = (['colour', 'shape'] as const).map((k, i) => {
    const t = bc3Array(faceData[i], faceManifest.files[k], faceManifest.size, faceManifest.layers, bc);
    t.colorSpace = THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.anisotropy = software ? 1 : 16;
    t.needsUpdate = true;
    t.name = `faces-${k}`;
    return t;
  });
  return {
    gpuPose: (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true,
    manifest,
    vertices: new Float32Array(bin, L.vertices.offset, L.vertices.bytes / 4),
    bones: new Uint8Array(bin, L.bones.offset, L.bones.bytes),
    indices: new Uint16Array(bin, L.indices.offset, L.indices.bytes / 2),
    animHalf: new Uint16Array(bin, L.anim.offset, L.anim.bytes / 2),
    tiles,
    cards,
    cardManifest,
    faces,
    faceShape,
    faceManifest,
  };
}

// ---------------------------------------------------------------- small maths (CPU side, same as the shader)

const BONES = 38;
const TEX_W = BONES * 2;
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------- detail levels

/** Detail levels by camera distance (m): close (step 7b2: out to 30 m), mid, far; beyond, the stand-in figure. */
export const KIN_LOD_DIST = [30, 70, 220] as const;
/** At most this many people at the close level (posed ones included): in a dense crowd its edge pulls in (not below
 *  CLOSE_MIN_M), so the close level's GPU cost stays in budget (step 7b2: 7b had about 87 there). */
export const MAX_CLOSE = 80;
const CLOSE_MIN_M = 15;
const LOD_BAND = 0.1;
const STANDIN_HIDE = new THREE.Color(0.32, 0.22, 0.14);
/** Step 58: how fast a drawn person's facing follows the rules' (1/s; 16 = about 95 % in 0.2 s). */
const TURN_EASE = 16;
/** At most this many people get the close treatment (CPU pose with foot IK, look-at, lean, springs). */
export const MAX_POSED = 40;
const CAP = 512;

/** Instance layout: iP (feet, tribe + tint), iQ (turn), iA (anim rows / pose), iL (look, fade). */
const INST = ['iP', 'iQ', 'iA', 'iL'] as const;
const INST_STRIDE = 16;
/** Vertex: position 3, normal 3, uv 2, kA (kind, ex 3), kS (spring, style), bone indices 4, weights 4. */
const V_STRIDE = 22;

const uSunDir = uniform(new THREE.Vector3(0, 1, 0));
const uSunCol = uniform(new THREE.Color(1, 1, 1));

interface Batch {
  mesh: THREE.Mesh;
  geom: THREE.InstancedBufferGeometry;
  inst: THREE.InstancedInterleavedBuffer;
  n: number;
  triangles: number;
}

const isKind = (k: N, v: number): N => step(abs(k.sub(v)), float(0.5));

/** Quaternion rotate in the shader. */
const rotQ = (q: N, v: N): N => {
  const t = cross(q.xyz, v).mul(2);
  return v.add(t.mul(q.w)).add(cross(q.xyz, t));
};
const nlerpQ = (a: N, b: N, t: N): N => {
  const s = mix(float(1), float(-1), step(dot(a, b), float(0)));
  return normalize(mix(a, b.mul(s), t));
};

function valueNoise2(p: N): N {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(f.mul(-2).add(3));
  const h = (o: N): N => fract(sin(dot(i.add(o), vec2(127.1, 311.7))).mul(43758.5453));
  return mix(mix(h(vec2(0, 0)), h(vec2(1, 0)), u.x), mix(h(vec2(0, 1)), h(vec2(1, 1)), u.x), u.y);
}

/**
 * Step 7c: the crowd's poses on the GPU, one thread per person, the same maths as blendPose (kinPose.ts): two rows,
 * each between two frames, blended by turns only; the root's position blended, every other joint placed from its
 * parent at the rest offset. Out: per slot, per bone (q, t) as the pose texture has them. Jobs: (row A, row B, blend,
 * body) per slot, filled by the CPU each frame.
 */
function poseCompute(a: KinAssets, anim: THREE.Texture): { jobs: THREE.StorageBufferAttribute; count: N; node: N; read: N } {
  const NB = BONES;
  const parents = a.manifest.bones.map((b) => b.parent);
  const jobs = new THREE.StorageBufferAttribute(new Float32Array(CAP * 4), 4);
  const out = new THREE.StorageBufferAttribute(new Float32Array(CAP * TEX_W * 4), 4);
  const jobsR = storage(jobs, 'vec4', CAP).toReadOnly();
  const outW = storage(out, 'vec4', CAP * TEX_W);
  const read = storage(out, 'vec4', CAP * TEX_W).toReadOnly();
  const count = uniform(0);
  const heads = uniformArray(a.manifest.bodies.flatMap((b) => b.head.map((h) => new THREE.Vector3(h[0], h[1], h[2]))), 'vec3');
  const node = Fn(() => {
    const i = int(instanceIndex);
    If(float(i).lessThan(count), () => {
      const job = jobsR.element(i);
      const body = int(job.w.add(0.5));
      const col0 = body.mul(TEX_W);
      const rA = int(floor(job.x)), fA = fract(job.x), rB = int(floor(job.y)), fB = fract(job.y), w = job.z;
      const q4 = (row: N, b: number): N => textureLoad(anim, ivec2(col0.add(b * 2), row));
      const t3 = (row: N, b: number): N => textureLoad(anim, ivec2(col0.add(b * 2 + 1), row)).xyz;
      const qs: N[] = [], ps: N[] = [];
      for (let b = 0; b < NB; b++) {
        const h = heads.element(body.mul(NB).add(b));
        const qa0 = q4(rA, b), qa1 = q4(rA.add(1), b), qb0 = q4(rB, b), qb1 = q4(rB.add(1), b);
        const q = nlerpQ(nlerpQ(qa0, qa1, fA), nlerpQ(qb0, qb1, fB), w).toVar();
        let pos: N;
        if (parents[b] < 0) {
          const pa = mix(rotQ(qa0, h).add(t3(rA, b)), rotQ(qa1, h).add(t3(rA.add(1), b)), fA);
          const pb = mix(rotQ(qb0, h).add(t3(rB, b)), rotQ(qb1, h).add(t3(rB.add(1), b)), fB);
          pos = mix(pa, pb, w).toVar();
        } else {
          const pp = parents[b];
          pos = ps[pp].add(rotQ(qs[pp], h.sub(heads.element(body.mul(NB).add(pp))))).toVar();
        }
        qs.push(q);
        ps.push(pos);
        const base = i.mul(TEX_W).add(b * 2);
        outW.element(base).assign(q);
        outW.element(base.add(1)).assign(vec4(pos.sub(rotQ(q, h)), 0));
      }
    });
  })().compute(CAP);
  return { jobs, count, node, read };
}

/**
 * The Kin material. posed: the close detail level (each instance reads its own row of the CPU-made pose texture,
 * with IK and the code layers); otherwise the crowd (two clips from the baked animation texture, each between two
 * frames, blended).
 */
function kinMaterial(a: KinAssets, anim: THREE.Texture, pose: THREE.Texture, posed: boolean, poseRead: N = null): THREE.MeshStandardNodeMaterial {
  const K = a.manifest.kinds;
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0 });
  const iP = attribute('iP', 'vec4'), iQ = attribute('iQ', 'vec4'), iA = attribute('iA', 'vec4'), iL = attribute('iL', 'vec4');
  const pos = attribute('position', 'vec3'), nrm = attribute('normal', 'vec3');
  const kA = attribute('kA', 'vec4'), kS = attribute('kS', 'vec2');
  const bI = attribute('bI', 'vec4'), bW = attribute('bW', 'vec4');
  // iL.y = hair + 16 beard + 64 body; iL.z = hair tone + 4 necklace + 64 carrying + 128 prop (0 none, 1 axe, 2 club, 3 stick).
  const body = floor(iL.y.add(0.5).div(64));
  const rest = iL.y.sub(body.mul(64));
  const beardS = floor(rest.add(0.5).div(16));
  const hairS = floor(rest.sub(beardS.mul(16)).add(0.5));
  const col0 = int(body.mul(TEX_W));
  // Which pieces this person wears: hair style, beard, the log bundle while carrying.
  const style = kS.y;
  const propN = floor(iL.z.add(0.5).div(128));
  const looksL = iL.z.sub(propN.mul(128));
  const carry = step(63.5, looksL);
  const PS = a.manifest.propStyles;
  const isStyle = (n: number): N => step(abs(style.sub(n)), 0.5);
  // Step 7c: the prop in hand; the belt axe shows unless the axe is in hand.
  const propShown = max(
    max(isStyle(PS.axe).mul(step(abs(propN.sub(1)), 0.5)), isStyle(PS.club).mul(step(abs(propN.sub(2)), 0.5))),
    max(isStyle(PS.stick).mul(step(abs(propN.sub(3)), 0.5)), isStyle(PS.beltAxe).mul(float(1).sub(step(abs(propN.sub(1)), 0.5)))),
  );
  // Step 7e: iP.w = tribe + 4 role + tint; the gear mesh's vertices carry style 200 + 10 role.
  const roleV = floor(floor(iP.w).div(4));
  const gearShown = step(abs(style.sub(roleV.mul(10).add(200))), 0.5).mul(step(0.5, roleV));
  // Step 7f: accessories by this person's look bits (iL.z necklace field: 4 necklace, 8 pouch; iL.w: 128 fur piece).
  const neckF = floor(looksL.sub(carry.mul(64)).div(4));
  const hasNeck = max(step(0.5, fract(floor(neckF.div(4)).div(2))), step(abs(roleV.sub(3)), 0.5));
  const hasPouch = step(0.5, fract(floor(neckF.div(8)).div(2)));
  const furN = floor(iL.w.div(128)).sub(floor(iL.w.div(256)).mul(2));
  // Step 9a: iL.w 256 x log mode: 0 the 7c bundle, 1 one pine log, 2 one birch log (a real log on the shoulder: the
  // bundle's first log, thickened along its normals; the other two and the bindings hidden).
  const logMode = floor(iL.w.div(256));
  const oneLog = step(0.5, logMode);
  const isLogV = isKind(kA.x, K.logs);
  const hideLog = oneLog.mul(max(isLogV.mul(step(0.5, kA.y)), isKind(kA.x, K.cord).mul(step(abs(style.sub(a.manifest.carryStyle)), 0.5))));
  const posC = pos.add(nrm.mul(oneLog.mul(isLogV).mul(0.048)));
  const AS = a.manifest.accStyles ?? { pouch: -1, necklace: -1, fur: -1 };
  const accShown = max(max(isStyle(AS.pouch).mul(hasPouch), isStyle(AS.necklace).mul(hasNeck)), isStyle(AS.fur).mul(furN));
  const shown = max(
    max(gearShown, accShown),
    max(
    max(step(style, 0.5), step(abs(style.sub(hairS)), 0.5).mul(step(style, 9.5))),
    max(max(step(abs(style.sub(beardS.add(a.manifest.beardBase))), 0.5).mul(step(0.5, beardS)), step(abs(style.sub(a.manifest.carryStyle)), 0.5).mul(carry)), propShown),
  ));
  // Skinning: per bone a turn q and a shift t (v' = q v + t), blended over 4 bones.
  const fetch = (row: N, b: N): [N, N] => {
    const x = col0.add(int(b).mul(2));
    return [textureLoad(anim, ivec2(x, int(row))), textureLoad(anim, ivec2(x.add(1), int(row))).xyz];
  };
  const boneAt = (b: N): [N, N] => {
    if (posed) {
      const x = int(b).mul(2);
      const r = int(iA.x);
      return [textureLoad(pose, ivec2(x, r)), textureLoad(pose, ivec2(x.add(1), r)).xyz];
    }
    if (poseRead) {
      // Step 7c: this person's pose, built by the compute pass (iA.x = slot), bone lengths kept.
      const base = int(iA.x).mul(TEX_W).add(int(b).mul(2));
      return [poseRead.element(base), poseRead.element(base.add(1)).xyz];
    }
    // WebGL2 fallback: two rows, each between two frames, q and t blended separately (arms stretch in cross-fades).
    const rA = floor(iA.x), fA = fract(iA.x), rB = floor(iA.y), fB = fract(iA.y);
    const [qa0, ta0] = fetch(rA, b), [qa1, ta1] = fetch(rA.add(1), b);
    const [qb0, tb0] = fetch(rB, b), [qb1, tb1] = fetch(rB.add(1), b);
    const qa = nlerpQ(qa0, qa1, fA), qb = nlerpQ(qb0, qb1, fB);
    return [nlerpQ(qa, qb, iA.z), mix(mix(ta0, ta1, fA), mix(tb0, tb1, fB), iA.z)];
  };
  let sp: N = vec3(0);
  let sn: N = vec3(0);
  for (const c of ['x', 'y', 'z', 'w'] as const) {
    const [q, t] = boneAt(bI[c]);
    const w = bW[c];
    sp = sp.add(rotQ(q, posC).add(t).mul(w));
    sn = sn.add(rotQ(q, nrm).mul(w));
  }
  // Spring sway (close: from the CPU springs; the vertex weight is 0 at the root of a sash end, hem or lock).
  if (posed) sp = sp.add(iA.yzw.mul(kS.x));
  // iL.w = fade (0..2) + 2 x size step: the person's size 0.9 + step / 250 (step 7b2: stride +-4 %).
  const iLw = iL.w.sub(floor(iL.w.div(128)).mul(128));
  const sizeStep = floor(iLw.mul(0.5));
  const local: N = sp.mul(shown).mul(float(1).sub(hideLog)).mul(sizeStep.div(250).add(0.9));
  const vLog = varying(logMode);
  mat.positionNode = iP.xyz.add(rotQ(iQ, local));

  const vN = varying(vec4(normalize(rotQ(iQ, sn)), kA.x));
  const vE = varying(vec4(kA.yzw, iL.x));
  const vU = varying(vec4(attribute('uv', 'vec2'), iP.w, looksL));
  const vR = varying(vec4(pos, iLw.sub(sizeStep.mul(2))));
  const vW = varying(rotQ(iQ, local).add(iP.xyz));
  const vRN = varying(nrm);
  // Face (step 7b2): front planar through this body's eye centres, like tools/faceTextures.mjs placed the photo.
  const F = a.faceManifest;
  const eyesU = fixedArray(a.manifest.bodies.map((b) => new THREE.Vector3(b.eyes[0], b.eyes[1], b.eyes[2])), 'vec3');
  const eyeB = eyesU.element(int(body));
  const fk = float(F.eyeHalf).div(eyeB.x);
  const vF = varying(vec4(pos.x.mul(fk).add(0.5), eyeB.y.sub(pos.y).mul(fk).add(F.eyeV), body, smoothstep(0.1, 0.45, nrm.z).mul(step(eyeB.y.sub(0.2), pos.y))));

  // ---- surface
  const kind = vN.w;
  const ex = vE.xyz;
  const uv = vU.xy;
  const tribeRole = floor(vU.z), tint = fract(vU.z);
  const role = floor(tribeRole.div(4));
  const tribe = tribeRole.sub(role.mul(4));
  const looks = vU.w;
  const looks16 = looks.sub(step(63.5, looks).mul(64));
  const neckMask = floor(looks16.div(4));
  const hairTone = looks16.sub(neckMask.mul(4));
  // (Step 7f: the necklace field also carries the necklace and pouch bits; the bead bits are its low two.)
  const neckBits = neckMask.sub(floor(neckMask.div(4)).mul(4));
  const isSkin = isKind(kind, K.skin), isEye = isKind(kind, K.eye), isTunic = isKind(kind, K.tunic), isLeg = isKind(kind, K.leggings);
  const isShoe = isKind(kind, K.shoe), isCord = isKind(kind, K.cord), isSash = isKind(kind, K.sash), isBone = isKind(kind, K.bone);
  const isTurq = isKind(kind, K.turquoise), isWood = isKind(kind, K.wood), isStone = isKind(kind, K.stone), isWrap = isKind(kind, K.wrap);
  const isPouch = isKind(kind, K.pouch), isHair = max(isKind(kind, K.hair), isKind(kind, K.beard)), isLogs = isKind(kind, K.logs);
  // Step 7e: the warriors' and the Wanderer's gear.
  const isFur = isKind(kind, K.fur), isPlate = isKind(kind, K.plate), isRobe = isKind(kind, K.robe), isDark = isKind(kind, K.dark);
  const isShield = isKind(kind, K.shield), isApron = isKind(kind, K.apron);
  const gearTri = max(max(isFur, isRobe), max(isDark, isApron));
  const hideish = max(max(isTunic, isLeg), max(max(isShoe, isWrap), isPouch));
  // Outfit (step 7b2, from the tunic tint): 0 pale buckskin, stitched hem; 1 smoked, fringed; 2 smoked, frayed, leg
  // wraps; 3 dark smoked, laced, leg wraps.
  const outfit = min(floor(tint.mul(4)), float(3));
  const wrapsOn = step(1.5, outfit);
  // Tile layers: skin 0, suede 1, cloth 2, fur 3, rope 4, smoked hide 5, wraps 6, trims 7. Hide pieces are the smoked
  // hide; leggings of outfits 2 and 3 the wraps.
  const layerF = isSkin.mul(0).add(hideish.mul(5)).add(isLeg.mul(wrapsOn)).add(isSash.mul(2)).add(isCord.mul(4)).add(isLogs.mul(1)).add(isWood.mul(1))
    .add(isFur.mul(3)).add(max(isDark, max(isApron, isPlate)).mul(5)).add(max(isRobe, isShield).mul(1));
  const layer = int(layerF.add(0.5));
  // Skin and hide: projected from the rest pose (three axes, blended), so the base mesh's uv seams don't show.
  // Strips and tubes (sash, cords, wood, logs) have their own uv in metres.
  const isTri = max(max(isSkin, hideish), gearTri);
  const triSize = mix(float(0.42), float(0.2), isSkin);
  const rp = vR.xyz.div(triSize);
  const wt0 = abs(normalize(vRN)).pow(vec3(4));
  const wt = wt0.div(wt0.x.add(wt0.y).add(wt0.z));
  const uvX = rp.zy, uvY = rp.xz, uvZ = rp.xy;
  const domX = step(max(wt.y, wt.z), wt.x), domY = step(wt.z, wt.y).mul(float(1).sub(domX));
  const uvDom = mix(mix(uvZ, uvY, domY), uvX, domX);
  const uvOwn = mix(mix(uv.div(0.4), vec2(uv.x.mul(0.09).div(0.18), uv.y.div(0.18)), isSash), uv.div(0.05), isCord);
  const uvT: N = mix(uvOwn, uvDom, isTri);
  const texOwn = texture(a.tiles.colour, uvT).depth(layer);
  const texTri = texture(a.tiles.colour, uvX).depth(layer).mul(wt.x).add(texture(a.tiles.colour, uvY).depth(layer).mul(wt.y)).add(texture(a.tiles.colour, uvZ).depth(layer).mul(wt.z));
  const tex = mix(texOwn, texTri, isTri);
  const surf = texture(a.tiles.surface, uvT).depth(layer);
  const nt = texture(a.tiles.normal, uvT).depth(layer).xy.mul(2).sub(1);
  const lum = dot(tex.rgb, vec3(0.2126, 0.7152, 0.0722));
  // Skin: the tone, with the photo's grain as detail only.
  const skinTones = fixedArray(SKIN_TONES.map((h) => new THREE.Color(h)), 'color');
  // (Step 7f: iL.x = skin tone + 8 if this person wears the ochre face paint.)
  const paintOn = step(7.5, vE.w);
  const st = vE.w.sub(paintOn.mul(8));
  const sti = min(floor(st), float(3));
  const skinCol = mix(skinTones.element(int(sti)), skinTones.element(int(sti.add(1))), st.sub(sti));
  const skinAvg = a.tiles.manifest.materials[0].avgLinear[1];
  let col: N = skinCol.mul(clamp(lum.div(skinAvg), 0.8, 1.2));
  const hairTones = fixedArray(HAIR_TONES.map((h) => new THREE.Color(h)), 'color');
  const hti = min(floor(hairTone), float(2));
  const hairCol = mix(hairTones.element(int(hti)), hairTones.element(int(hti.add(1))), hairTone.sub(hti));
  // Face, where no photo reaches (the sides): brows in the hair colour, lips a little darker and warmer.
  col = mix(col, hairCol.mul(1.3).add(col.mul(0.25)), ex.x.mul(0.8).mul(isSkin));
  col = mix(col, col.mul(vec3(0.78, 0.6, 0.58)), ex.z.mul(0.7).mul(isSkin));
  // Eyes: soft off-white, a dark brown iris, no bright whites (keeps them from staring at game zoom).
  const eyeCol = mix(mix(vec3(0.5, 0.46, 0.4), vec3(0.12, 0.07, 0.04), ex.x), vec3(0.02), ex.y);
  col = mix(col, eyeCol, isEye);
  // The face photo (step 7b2): its detail as a ratio to the local skin, on this person's own tone, with its shading
  // as AO; blended out at the hairline, ears and chin into the skin tile. On the eyes: the photo's iris and lids, the
  // whites held down.
  const fuv = vF.xy;
  const inFace = step(0, fuv.x).mul(step(fuv.x, 1)).mul(step(0, fuv.y)).mul(step(fuv.y, 1)).mul(vF.w);
  const fcol = texture(a.faces, fuv).depth(int(vF.z.add(0.5)));
  const fshape = texture(a.faceShape, fuv).depth(int(vF.z.add(0.5)));
  const faceW = fcol.a.mul(inFace).mul(isSkin);
  col = mix(col, skinCol.mul(fcol.rgb.mul(2)).mul(fshape.b), faceW);
  col = mix(col, skinCol.mul(min(fcol.rgb.mul(2), vec3(1.15))).mul(0.85), isEye.mul(inFace).mul(0.85));
  // Ochre paint, on top: two crisp thin stripes across each cheekbone.
  // (Two 2 mm stripes on each cheekbone, from below the eye out towards the ear; edges anti-aliased by the screen.)
  const cheek = abs(fuv.x.sub(0.5));
  const sw = max(fwidth(fuv.y), float(0.0005));
  const band = (c: number): N => smoothstep(sw.add(0.0022), float(0.0022), abs(fuv.y.sub(c)));
  const stripes = max(band(0.465), band(0.5)).mul(smoothstep(0.1, 0.12, cheek)).mul(smoothstep(0.28, 0.25, cheek));
  col = mix(col, vec3(0.42, 0.13, 0.04), stripes.mul(isSkin).mul(inFace).mul(0.85).mul(paintOn));
  // Step 7e: the Shieldbearer's war paint, a band of ash across the eyes; the Emberthrower's soot-blackened arms.
  const isR = (n: number): N => step(abs(role.sub(n)), 0.5);
  const ash = smoothstep(0.035, 0.02, abs(fuv.y.sub(0.4))).mul(smoothstep(0.42, 0.36, cheek)).mul(isR(1)).mul(isSkin).mul(inFace);
  col = mix(col, vec3(0.42, 0.4, 0.37).mul(lum.mul(0.5).add(0.75)), ash.mul(0.8));
  const armZone = smoothstep(0.2, 0.32, abs(vR.x)).mul(step(vR.y, 1.42));
  const soot = armZone.mul(isR(2)).mul(isSkin).mul(valueNoise2(vR.xy.mul(18)).mul(0.5).add(0.55));
  col = mix(col, col.mul(vec3(0.22, 0.2, 0.19)), clamp(soot, 0, 1));
  // Hide: tunic from pale buckskin to smoked hide, seams darker, dirtier towards the hem; leggings and shoes darker.
  // The suede photo at half contrast (its blotches are too strong at this size), brightened.
  const suedeAvg = vec3(...a.tiles.manifest.materials[1].avgLinear);
  // Then pulled towards a greyer, smoked brown (the photo is orange-tan; on its own the tunic and leggings matched the
  // skin, and from game height the Kin read as bare): about half the saturation, a little darker.
  // Step 7b2: the hide is the T6 smoked hide (darker, greyer, folds and grime of its own, no blotches); the suede's
  // average is kept as the reference for its brightness.
  void suedeAvg;
  const smokedAvg = vec3(...a.tiles.manifest.materials[5].avgLinear);
  // At about half its contrast (at full, its folds read as crumpled stone), brought up to a little under the suede's
  // brightness, its own greyish brown kept.
  const hideRaw = mix(smokedAvg, tex.rgb, 0.5).mul(dot(suedeAvg, vec3(0.3, 0.59, 0.11)).div(dot(smokedAvg, vec3(0.3, 0.59, 0.11)))).mul(0.95);
  const hideTex = hideRaw.mul(vec3(1.04, 1.0, 0.94));
  // Hem trim (tile layer 7, one strip of four per outfit): a 6 cm band above the hem, round the skirt.
  const trimV = outfit.add(1).sub(clamp(ex.y.div(0.06), 0, 1)).mul(0.25);
  const trim = texture(a.tiles.colour, vec2(atan(vR.x, vR.z).mul(0.67), trimV)).depth(7);
  const trimW = isTunic.mul(step(ex.y, 0.06)).mul(step(vR.y, 0.8));
  const tunicCol = hideTex.mul(mix(vec3(1.05, 0.95, 0.82), vec3(0.72, 0.6, 0.48), tint)).mul(mix(float(1), float(0.62), ex.x)).mul(mix(float(1), float(0.8), ex.z));
  col = mix(col, tunicCol, isTunic);
  col = mix(col, trim.rgb.mul(mix(vec3(1.05, 0.95, 0.82), vec3(0.72, 0.6, 0.48), tint)).mul(1.1), trimW);
  col = mix(col, mix(hideTex.mul(vec3(0.62, 0.5, 0.4)), tex.rgb.mul(0.9), wrapsOn).mul(mix(float(1), float(0.75), ex.z)), isLeg);
  col = mix(col, hideTex.mul(vec3(0.5, 0.4, 0.31)), isShoe);
  col = mix(col, hideTex.mul(vec3(0.95, 0.85, 0.72)), isWrap);
  col = mix(col, hideTex.mul(vec3(0.58, 0.44, 0.32)), isPouch);
  // Cord, the tribe's woven sash, bone, turquoise, the axe.
  col = mix(col, tex.rgb.mul(vec3(0.8, 0.7, 0.58)), isCord);
  const dyes = fixedArray(TRIBE_DYES.map((h) => new THREE.Color(h)), 'color');
  // The sash: plant-dyed, worn cloth (step 7b2: the dye a third greyer and darker; it read as bright new fabric).
  const dye = dyes.element(int(tribe));
  // Step 7e: the Shade and the Wanderer wear nothing dyed (their sash is plain worn cloth).
  const undyed = step(3.5, role);
  const dyeOn = mix(dye, vec3(0.3, 0.25, 0.19), undyed);
  col = mix(col, mix(vec3(dot(dyeOn, vec3(0.3, 0.59, 0.11))), dyeOn, 0.7).mul(lum.mul(1.7).add(0.12)), isSash);
  // Step 7e gear. Fur: bison dark brown to wolf grey (ex.y), the fur tile's own light and dark.
  col = mix(col, tex.rgb.mul(mix(vec3(0.62, 0.46, 0.34), vec3(1.05, 1.02, 0.98), ex.y)).mul(1.1), isFur);
  // Plate armour: rows of boiled hide (dark red-brown) with bone plates between, a dark seam at each plate's edge.
  // (uv.x counts plates round the body; every third plate in alternate rows is bone; ex.x = metres above the row's lower edge.)
  const plateSeam = smoothstep(0.0, 0.06, abs(fract(uv.x).sub(0.5)).mul(-1).add(0.5));
  const plateN = floor(uv.x);
  const isBonePlate = step(fract(plateN.add(ex.y.mul(1.5)).div(3)), 0.2);
  const plateHide = hideTex.mul(vec3(0.55, 0.33, 0.21)).mul(mix(float(0.7), float(1.05), smoothstep(0, 0.1, ex.x)));
  const plateCol = mix(plateHide, vec3(0.6, 0.55, 0.45).mul(lum.mul(0.5).add(0.6)), isBonePlate.mul(0.85)).mul(mix(float(0.4), float(1), plateSeam));
  col = mix(col, plateCol, isPlate);
  // The Truthsinger's robe: pale hide, a band of the tribe's dye at the hem, ochre spirals painted over it.
  const spAng = atan(vR.x, vR.z);
  const spiral = smoothstep(0.82, 0.9, sin(spAng.mul(5).add(vR.y.mul(22))).mul(sin(vR.y.mul(7))));
  const robeCol = mix(mix(tex.rgb.mul(vec3(0.98, 0.88, 0.72)), vec3(0.4, 0.15, 0.06), spiral.mul(0.8)), mix(vec3(dot(dye, vec3(0.3, 0.59, 0.11))), dye, 0.7).mul(lum.mul(1.5).add(0.15)), step(ex.x, 0.12).mul(step(0.05, ex.x)));
  col = mix(col, robeCol, isRobe);
  col = mix(col, hideTex.mul(vec3(0.3, 0.29, 0.28)), isDark);
  col = mix(col, hideTex.mul(vec3(0.42, 0.28, 0.18)).mul(mix(float(0.55), float(1), smoothstep(0, 0.4, ex.x))), isApron);
  // Shield and drum: rawhide; the shield painted with the tribe's mark (a ring, a disc and four strokes), the drum plain.
  const sr = ex.x, sa = ex.y;
  const mark = max(max(step(abs(sr.sub(0.8)), 0.06), step(sr, 0.2)), step(0.92, cos(sa.mul(4))).mul(step(0.32, sr)).mul(step(sr, 0.62)));
  const hideRaw2 = tex.rgb.mul(vec3(0.95, 0.83, 0.62));
  col = mix(col, mix(hideRaw2, mix(vec3(dot(dye, vec3(0.3, 0.59, 0.11))), dye, 0.75).mul(0.8), mark.mul(float(1).sub(ex.z)).mul(0.9)), isShield);
  col = mix(col, vec3(0.78, 0.72, 0.6), isBone);
  col = mix(col, vec3(0.12, 0.45, 0.42), isTurq);
  col = mix(col, tex.rgb.mul(vec3(0.85, 0.62, 0.45)), isWood);
  col = mix(col, vec3(0.15, 0.15, 0.16).mul(lum.add(0.6)), isStone);
  // Logs: bark, each log a little different.
  col = mix(col, tex.rgb.mul(vec3(0.62, 0.52, 0.42)).mul(ex.x.mul(0.12).add(0.85)), isLogs);
  // Step 9a: a carried log in its tree's bark: pine reddish-brown and scaly, birch chalky white with dark marks.
  const texLum = dot(tex.rgb, vec3(0.2126, 0.7152, 0.0722));
  const pineLog = tex.rgb.mul(vec3(0.95, 0.62, 0.4)).mul(0.95);
  const birchLog = mix(vec3(0.74, 0.72, 0.66).mul(texLum.mul(0.7).add(0.66)), vec3(0.13, 0.11, 0.1), smoothstep(0.1, 0.05, texLum));
  col = mix(col, mix(pineLog, birchLog, step(1.5, vLog)), isLogs.mul(step(0.5, vLog)));
  // Hair: the card's own light and dark, in this person's hair colour; caps are opaque.
  const card = texture(a.cards, uv).depth(int(ex.x.add(0.5)));
  const cardLum = dot(card.rgb, vec3(0.2126, 0.7152, 0.0722));
  const cardAvg = fixedArray(a.cardManifest.cards.map((c) => 0.2126 * c.avgLinear[0] + 0.7152 * c.avgLinear[1] + 0.0722 * c.avgLinear[2]), 'float');
  col = mix(col, hairCol.mul(clamp(cardLum.div(cardAvg.element(int(ex.x.add(0.5)))), 0.3, 2.2)), isHair);
  // Beards: some skin shows through (a short beard is never a solid black patch).
  col = mix(col, mix(skinCol.mul(0.55), col, 0.7), isKind(kind, K.beard));
  let alpha: N = mix(float(1), max(card.a, ex.y), isHair);
  // Hairline and beard edge: caps carry an edge field (ex.z = 0.5 + metres inside); cut there, broken up like strands.
  // (Fine and short on beards: long jags there read as drips.)
  const strand = valueNoise2(uv.mul(vec2(90, 6))).sub(0.35).mul(mix(float(0.014), float(0.004), isKind(kind, K.beard)));
  alpha = alpha.mul(mix(float(1), max(step(ex.z, 0.001), step(strand.add(0.5), ex.z)), isHair));
  // Necklace pieces this person doesn't wear.
  // (Step 7e: the Truthsinger wears every bead.)
  const allBeads = step(abs(role.sub(3)), 0.5);
  alpha = alpha.mul(float(1).sub(isBone.mul(step(0.5, fract(neckBits.div(2)))).mul(float(1).sub(allBeads)))).mul(float(1).sub(isTurq.mul(step(1.5, neckBits)).mul(float(1).sub(allBeads))));
  // Ragged tunic hem: pointed tongues of different lengths round the leg (ex.y = height above the hem line).
  const ang = atan(vR.x, vR.z);
  // Above the belt (the top's neck and arm holes) only a light fray, from the field in ex.y as well.
  const topEdge = step(0.8, vR.y);
  const fray = valueNoise2(vec2(ang.mul(14), vR.y.mul(40))).mul(0.012);
  const tongue = mix(abs(fract(ang.mul(2.2)).sub(0.5)).mul(0.07).add(valueNoise2(vec2(ang.mul(9), 0.5)).mul(0.03)), fray, topEdge);
  alpha = alpha.mul(mix(float(1), step(tongue, ex.y), isTunic));
  // Step 7f: the hide's thickness at its cut edges (hem, neck, arm holes): a turned, lighter edge and a dark stitch
  // line just inside it, following the ragged cut.
  const fromCut = ex.y.sub(tongue);
  const turned = smoothstep(0.011, 0.003, fromCut).mul(isTunic);
  const stitchLine = smoothstep(0.004, 0.0, abs(fromCut.sub(0.016))).mul(isTunic).mul(step(0.5, fract(ang.mul(40).add(vR.y.mul(60)))));
  col = col.mul(float(1).add(turned.mul(0.22))).mul(float(1).sub(stitchLine.mul(0.45)));
  // Step 7e: ragged, torn hems on the fur, robe and wraps (ex.x = metres above the hem).
  const torn = valueNoise2(vec2(ang.mul(16), 1.5)).mul(0.05).add(abs(fract(ang.mul(3.1)).sub(0.5)).mul(0.04));
  alpha = alpha.mul(mix(float(1), step(torn, ex.x), max(isFur, max(isDark, isRobe)).mul(float(1).sub(step(0.99, ex.x)))));
  // Frayed sash ends.
  alpha = alpha.mul(mix(float(1), step(ex.x, valueNoise2(vec2(uv.x.mul(36), 2.5)).mul(0.1).add(0.88)), isSash));
  // Level-of-detail cross-fade (screen-door dither).
  const fade = fract(vR.w), other = step(1, vR.w);
  const dith = interleavedGradientNoise(screenCoordinate.xy);
  // As a mask (discard), not through the alpha: alpha-to-coverage smooths alpha by its screen derivative, which
  // turned the per-pixel dither into 75 % / 25 % coverage and left both halves of a cross-fade see-through.
  mat.maskNode = mix(step(dith, fade), step(fade, dith), other).greaterThan(0.5);
  // Normals: the tile's normal map on a frame from the screen-space derivatives (no tangents stored).
  const Nn: N = normalize(vN.xyz);
  const dp1 = dFdx(vW), dp2 = dFdy(vW), duv1 = dFdx(uvT), duv2 = dFdy(uvT);
  const dp2p = cross(dp2, Nn), dp1p = cross(Nn, dp1);
  const T = dp2p.mul(duv1.x).add(dp1p.mul(duv2.x));
  const B = dp2p.mul(duv1.y).add(dp1p.mul(duv2.y));
  const inv = inverseSqrt(max(max(dot(T, T), dot(B, B)), float(1e-12)));
  const bump = mix(float(0.6), float(0.25), isSkin).mul(float(1).sub(max(isHair, max(isEye, max(isBone, isTurq)))));
  let nW: N = normalize(T.mul(inv).mul(nt.x.mul(bump)).add(B.mul(inv).mul(nt.y.mul(bump))).add(Nn));
  // The face's own soft normal (from its photo), on a frame from the face uv (v runs down the face).
  const fd1 = dFdx(fuv), fd2 = dFdy(fuv);
  const Tf = dp2p.mul(fd1.x).add(dp1p.mul(fd2.x)), Bf = dp2p.mul(fd1.y).add(dp1p.mul(fd2.y));
  const invF = inverseSqrt(max(max(dot(Tf, Tf), dot(Bf, Bf)), float(1e-12)));
  const fn = fshape.xy.mul(2).sub(1);
  const nFace = normalize(Tf.mul(invF).mul(fn.x).sub(Bf.mul(invF).mul(fn.y)).add(Nn).add(T.mul(inv).mul(nt.x.mul(0.12))).add(B.mul(inv).mul(nt.y.mul(0.12))));
  nW = normalize(mix(nW, nFace, faceW));
  // Skin: a soft wrap of sunlight into the shadowed side (light scatters a little under skin).
  const ndl = dot(Nn, uSunDir);
  const wrapK = clamp(ndl.add(0.5).div(1.5), 0, 1).sub(clamp(ndl, 0, 1));
  // A faint rim of sky and sun light round the silhouette (people and their clothes stand out from the ground).
  const toEye = normalize(cameraPosition.sub(vW));
  const rim = float(1).sub(clamp(dot(Nn, toEye), 0, 1)).pow(3).mul(0.1).mul(float(1).sub(isHair));
  // Step 7c: wet and darker below the water line (the sea is at radius R), a faint light line at the surface.
  const rW = length(vW);
  col = col.mul(mix(float(1), float(0.6), float(1).sub(smoothstep(R - 0.01, R + 0.05, rW)))).add(float(0.05).mul(float(1).sub(smoothstep(0, 0.018, abs(rW.sub(R))))));
  // Step 7e: the palms' fire lights the Emberthrower's arms and chest from below and in front (no light: a glow).
  const fireGlow = isR(2).mul(smoothstep(0.6, 1.0, vR.y)).mul(smoothstep(1.6, 1.25, vR.y)).mul(clamp(normalize(vRN).z.add(0.3), 0, 1));
  const emissive = col.mul(uSunCol).mul(wrapK.mul(0.07).mul(isSkin).add(rim)).add(col.mul(vec3(0.9, 0.38, 0.1)).mul(fireGlow.mul(0.55)));
  mat.colorNode = Fn(() => col)();
  mat.emissiveNode = emissive;
  // Hide, cloth, wood and stone are matt (a low roughness shows the blue sky on dark things); skin a little sheen.
  const matt = clamp(surf.x, 0.62, 1);
  // Skin rougher than before (step 7b2: it read shiny), a gentle sheen only.
  mat.roughnessNode = mix(mix(mix(matt, float(0.64), isSkin), float(0.3), max(isEye, isTurq)), float(0.5), max(isBone, isStone));
  mat.normalNode = transformNormalToView(nW);
  mat.opacityNode = alpha;
  mat.alphaTest = 0.5;
  mat.alphaToCoverage = true;
  mat.side = THREE.DoubleSide;
  mat.name = posed ? 'kin-posed' : 'kin-crowd';
  void length;
  return mat;
}

// ---------------------------------------------------------------- per-person animation state

/** Step 207: who steps into their blows, keeps a distance on guard and shows each hit. */
/** Step 207: how long a guard is kept once nobody is fought (s). */
/** Step 207: how far in front of a Shaman's hips her clothes are (m). */
const SHAMAN_SKIN = 0.15 * SPIRIT_SCALE;
const FOUGHT_S = 1.2;
/** Step 207: under a chant: how long the knees take to give, and how long before it wins them they start to rise (s). */
const HEED_SINK = 1.5, HEED_UP = 1.5, HEED_UP_WARRIOR = 1.15;
const heldBy = (role: number): string => (role === ROLE_SHIELD ? '-shield' : role === ROLE_SHADE ? '-shade' : role === ROLE_EMBER ? '-ember' : '');
/** Step 207: how long after a fireball met their shield they are back where the rules have them (s). */
const BRACE_END = 1.7;
const MELEE = (role: number): boolean => role === ROLE_KIN || role === ROLE_SHIELD || role === ROLE_SHADE || role === ROLE_SINGER || role === ROLE_EMBER;
/** A clip played once over the rest. `back` (step 207): a blow interrupted by a hit, taken up again in time to land. */
interface Ov { name: string; t: number; next?: string; as?: string; dur?: number; rate?: number; amp?: number; fight?: boolean; hurt?: boolean; back?: Ov }
interface Person {
  id: number;
  /** Step 77 (Lowest preset): drawn as a far figure last frame, and the time saved up while its animation waits. */
  wasFar?: boolean;
  farDt?: number;
  look: KinLook;
  tribe: number;
  /** Interpolation between the rules' ticks: positions and headings (unit vectors / tangents). */
  p0: THREE.Vector3;
  p1: THREE.Vector3;
  h0: THREE.Vector3;
  h1: THREE.Vector3;
  /** Drawn this frame. */
  dir: THREE.Vector3;
  head: THREE.Vector3;
  feet: THREE.Vector3;
  /** How far the feet are from the camera this frame (m). */
  camM: number;
  groundM: number;
  speed: number;
  turnRate: number;
  carrying: boolean;
  /** Step 7b2: the rules' gait (jogging on a task or order), eased 0..1 over 0.3 s. */
  running: boolean;
  runW: number;
  /** Village life: talking (group id, 0 none), speaking, the speaker listened to (id, 0 none). */
  group: number;
  speaking: boolean;
  listenTo: number;
  /** The standing clip now, and the one it is fading from (with the time since). */
  standName: string;
  prevName: string;
  swapT: number;
  /** Turns spoken (picks the talk clip), the person looked at while speaking, and when to look at the next. */
  turns: number;
  lookAt: number;
  lookT: number;
  /** Step 116: the new people's way of standing now, and the frame it was last drawn in. */
  rest: RestState;
  /** Step 225: worshipping their Shaman; what the last look round said (she is near, still, an enemy near), when to look
   *  again (s), where she stands; just risen (the kneel still fading out); the heading kept after it, and the rules' one then. */
  wor: Worship;
  worSee: { want: boolean; still: boolean; alarm: boolean };
  worT: number;
  worAt: THREE.Vector3;
  worUp: boolean;
  worHead: THREE.Vector3 | null;
  worWas: THREE.Vector3;
  restSeen: number;
  /** Until when (s of this view's clock) a warrior keeps its guard up. */
  guardTo: number;
  /** Step 207: until when they keep the fight's guard (a moment after it, and through a knock-down). */
  foughtTo: number;
  /** Who they look at (id, or -1), for how long yet (s), and the head's turn now (left, down, to the side). */
  eyeOn: number;
  eyeT: number;
  look3: { x: number; y: number; z: number };
  /** Step 117: the lean into turns, starts and stops; the speed a frame ago; the ground's slope under them (left, ahead), eased. */
  body: Lean;
  speedWas: number;
  /** Seconds they have been running. */
  ranS: number;
  slope: { x: number; z: number; drop: number };
  /** Nod and laugh clocks (s since started; negative = waiting). */
  nodT: number;
  laughT: number;
  /** Gait phase 0..1 (walk and run share it), idle clock (s). */
  phase: number;
  idleT: number;
  mode: 'idle' | 'start' | 'move' | 'stop' | 'turn';
  modeT: number;
  turnSign: number;
  /** Clip rows and blend this frame. */
  rowA: number;
  rowB: number;
  blend: number;
  /** Close range: springs, look-at, lean. */
  spring: THREE.Vector3;
  springV: THREE.Vector3;
  /** Look-at: yaw and pitch of the head (eased). */
  gaze: THREE.Vector2;
  lean: number;
  lastTick: number;
  seen: number;
  // ---- step 7c
  /** Prop in hand (0 none, 1 axe, 2 club, 3 digging stick); the log bundle shown (lags carrying through pick-up). */
  prop: number;
  /** Step 9a: a real log on the shoulder (0 none / the bundle, 1 pine, 2 birch); bucking a fallen trunk (downward blows). */
  logKind: number;
  buck: boolean;
  carryVis: boolean;
  /** Step 144: the load is a basket of food (kept through putting it down). */
  basket: boolean;
  /** The rules' body state (ALIVE..DROWNED), seconds left in it, seconds since the fall began; how it fell. */
  ust: number;
  secLeft: number;
  fallT: number;
  knockFront: boolean;
  killed: boolean;
  /** Thrown: from and to (unit directions) by the rules. */
  from: THREE.Vector3;
  land: THREE.Vector3;
  /** Debug action (DO_*), doing it, seconds since it began; the target (unit direction). */
  act: number;
  acting: boolean;
  actT: number;
  face: THREE.Vector3;
  /** Sparring: the rules' last swing and reaction ticks; a reaction waiting for its tick. */
  swingTick: number;
  reactTick: number;
  reactAt: number;
  reactKind: number;
  /** Step 25b: the last blow that reached it (rules tick), and the jolt it gave (1 at the blow, easing to 0) away from the striker. */
  hitTick: number;
  jolt: number;
  /** Step 207: standing against a fireball: seconds since (9: not), and where they stood. */
  braceT: number;
  braceAt: THREE.Vector3;
  joltDir: THREE.Vector3;
  /** A clip played once over the rest (gestures, swings, pick-up...), then the next one if any. */
  /** Step 11a: as: the new people's clip to play for it (a fight's sword, fireball push or shove); dur: its length. */
  /** Step 25c: rate (the swing's own speed round its contact, 0.88-1.12) and amp (how full the swing is, 0.82-1). */
  ov: Ov | null;
  /** Step 207: the enemy it fights (id, 0 none), its feet held by the rules, and how far it is drawn stepping into its blow (m): where to, and now. */
  foeId: number;
  planted: boolean;
  stepTo: number;
  stepIn: number;
  /** Step 207: how far it stands back from its enemy: on guard, at arm's length; and at once, when their heads would go through each other (m). */
  room: number;
  clear: number;
  /** Step 25c: fighting (an attack order with an enemy): steps start and stop sooner (no sliding feet), turns show sooner. */
  inFight: boolean;
  /** Step 207: how long a Truthsinger's chant has held them (s; -1: not at all). */
  heed: number;
  /** Step 258: which way the blow that killed them drove them; until when (lookClock) they grieve, and where; until when they cheer. */
  blowTo: THREE.Vector3 | null;
  griefTo: number;
  griefAt: THREE.Vector3;
  cheerTo: number;
  cheerN: number;
  /** Step 207: they were fighting when last on their feet (a Shade's dagger stays in its hand as it falls and gets up). */
  blade: boolean;
  /** Step 119: the last blow struck (never the same twice running). */
  blow: string;
  /** Wading (eased 0..1). */
  wading: boolean;
  /** Step 59: sick with Wasting Fever: coughs instead of standing idle. */
  sick: boolean;
  /** Trance Song: held by it, and how far they lean to a side now (rad). */
  tranced: boolean;
  swayed: number;
  wadeW: number;
  /** Loops: own rate (95-105 %) and start. */
  rate: number;
  loopOff: number;
  /** The ragdoll, in the frame it started in. */
  rag: Ragdoll | null;
  ragQ: THREE.Quaternion;
  ragFeet: THREE.Vector3;
  ragAcc: number;
  wantRag: boolean;
  /** Step 150: the new people's fall (fall.ts), and one asked for. */
  tumble: Fall | null;
  wantTumble: FallWhy | null;
  /** Step 188: how high they were last drawn over sea level (m): where a fall from a tower begins. */
  drawnM: number;
  /** The fall ended this frame or began: the bone pass fades over the change. */
  tumbleCut: boolean;
  /** Step 29: flung by a Whirlwind: seconds in the air (0: an ordinary knock). */
  windFly: number;
  /** A Whirlwind's throw goes round with the storm before it lets go: how far off the straight way they are now (m). */
  whirl: THREE.Vector3;
  /** Step 150: seconds in the air of any throw. */
  flyS: number;
  /** Getting up: clip, seconds into it; the turn and shift that line it up with the ragdoll (eased away). */
  gu: { name: string; t: number; yaw: number; off: V3; set: boolean } | null;
  /** The clip row held when a get-up hands over to standing. */
  holdRow: number;
  /** Drawn offsets: lift (thrown, no ragdoll), sink (drowning), fade (dying), the chop stance (eased 0..1). */
  lift: number;
  /** Spell book batch 5: Feather Walk: floating (the rules say so) and the drawn height above the ground (m). */
  floating: boolean;
  floatM: number;
  sink: number;
  fadeMul: number;
  /** Step 159: how far a Mist Veil has closed round them (0..1), and whether they are the player's own. */
  veilW: number;
  veilOwn: boolean;
  /** Step 164: how strong War Fever is in them (0..1). */
  feverW: number;
  /** Step 178: how sick the Wasting Fever makes them look (0..1), eased in and out. */
  sickW: number;
  /** Step 8: the evening routine's state (rules' EVE_*), the stance it holds (sitting, warming hands) and the fade
   *  going in at a Hut door (1 outside .. 0 inside). */
  eve: number;
  eveStance: string | null;
  /** A Wanderer sitting at its camp: for how long (s; below 0: still standing, about to), or null. */
  sitT: number | null;
  eveFade: number;
  chopW: number;
  /** Effects: the base work clip and its frame last time (to catch strokes), last footfall phase, last ripple. */
  evName: string;
  evF: number;
  stepPh: number;
  rippleT: number;
  // ---- step 7e
  /** The rules' role and a Shade's disguise; what is drawn (a disguised Shade is drawn as a Kin of that tribe). */
  role: number;
  disguisedAs: number;
  drawRole: number;
  drawTribe: number;
  /** A held stance over the standing clips (guard, chant, sitting); sneaking (the Shade's gait). */
  stance: string | null;
  sneak: boolean;
  /** The Emberthrower's fire in the palms (0..1, eased to fireWant); a timed event in the role's action. */
  fire: number;
  fireWant: number;
  roleEv: { name: string; t: number; done: boolean; target: THREE.Vector3 | null } | null;
  /** Debug: drawn in another tribe's colours (added to the tribe, mod 4). */
  tribeShift: number;
  /** Sitting and listening: the singer (world feet) faced. */
  faceTo: THREE.Vector3 | null;
  /** Step 58: last frame's clips (dead blending spots a switch against them), seconds since the last switch, its length. */
  lastPose: { a: string; at: number; ah: boolean; b: string; bt: number; bh: boolean; w: number; frame: number } | null;
  deadT: number;
  deadDur: number;
  /** Step 53: an Emberthrower fighting from a canoe or balloon stands up in it and turns to its target (null otherwise). */
  vesselFace: THREE.Vector3 | null;
  // ---- step 10b
  /** Inside a lodge, training (faded out at the door); the rules' sneaking last seen; the warrior's held stance. */
  inside: boolean;
  uSneak: boolean;
  // ---- step 13a: the new people
  /** The rules' chop counter (ticks into the cut); the dance's turn round the fire (rad); the last drawn clip and frame (props, palms). */
  work: number;
  danceA: number;
  ring: boolean;
  item: (Posed & { scale: number }) | null;
  warSt: string | null;
  /** A Kin-dummy (debug practice target): its last hit seen. */
  dummyHit: number;
  /** Step 11a: the rules' conversion tick last seen (-2: not yet seen). */
  converted: number;
}

/** The person shown in the unit viewer (not from the rules). */
export interface ViewerKin {
  dir: number[];
  heading: number[];
  look: KinLook;
  tribe: number;
  /** Clip name to hold, or 'auto' (from the speed). */
  clip: string;
  /** m/s: drives the gait in place (a treadmill). */
  speed: number;
  carrying: boolean;
  ik: boolean;
  /** -1 automatic, 0..2 detail level, 3 stand-in. */
  lod: number;
  /** Step 7e: the role shown (ROLE_*; 0 Kin). */
  role?: number;
}

export class KinView {
  readonly group = new THREE.Group();
  readonly manifest: KinManifest;
  /** [body][0 posed close, 1 crowd close, 2 mid, 3 far] */
  private readonly batches: Batch[][] = [];
  private warmFrames = 3;
  /** The close level's current edge (m), eased; -1 before the first frame. */
  private closeEdge = -1;
  /** [body]: shadows from the far mesh for everyone. */
  private readonly shadowBatches: Batch[] = [];
  /** Step 7e: [body][role - 1][slot as batches]: each role's gear (its own mesh, lods 3 + 3 (role - 1) + detail); [body][role - 1] its shadows. */
  private readonly gearBatches: Batch[][][] = [];
  private readonly gearShadow: Batch[][] = [];
  private readonly standIns: THREE.InstancedMesh;
  private readonly rings: THREE.InstancedMesh;
  private readonly marker: THREE.Mesh;
  private readonly markerOpacity = uniform(0);
  private markerT = 9;
  private readonly people = new Map<number, Person>();
  /** Step 225: the Shamans the player sees on their feet (main sets it each frame): the tribe, where, standing still. */
  leaders: readonly { tribe: number; feet: THREE.Vector3; still: boolean }[] = [];
  /** Step 207: the Shamans (caller.ts draws them), as those they fight see them. */
  shamans: (Fighters & { struck(id: number, blow: string, away: THREE.Vector3): void }) | null = null;
  fighter(id: number): Fighter | null {
    const p = this.people.get(id);
    if (!p || p.inside) return null;
    const pose = p.tumble && p.tumble.riseT > 0.2 ? 'rising' : p.ust === DOWN ? 'lying' : p.ust === ALIVE ? 'up' : 'gone';
    return { id, dir: p.dir, feet: p.feet, head: p.head, blow: p.blow ?? '', pose, tall: false, low: p.drawRole === ROLE_SHADE };
  }
  boneOf(id: number, bone: string, out: THREE.Vector3): boolean {
    const p = this.people.get(id);
    if (!p || !this.isNew(p)) return false;
    this.boneAt(p, bone, out);
    return true;
  }
  /** Fight Viewer: the blow drawn for someone now. */
  blowDrawn(id: number): string {
    return this.people.get(id)?.ov?.as ?? '';
  }
  /** Tools (Fight Viewer): how a fighter's blow meets the other, as last drawn (m, the striker's own frame: left, up, forward from fist or foot to the bone it goes for). */
  strikeInfo(id: number, foe: number): { clip: string; t: number; land: number; stepTo: number; stepIn: number; room: number; off: number[] } | null {
    const p = this.people.get(id), o = this.people.get(foe), S = STRIKES[(p?.ov?.as ?? '') as keyof typeof STRIKES];
    if (!p?.ov || !o || !S) return null;
    const v = this.boneAt(o, S.at, new THREE.Vector3()).sub(this.boneAt(p, /kick|stomp/.test(p.ov.as as string) ? 'ball_r' : /truth-(drum|over)/.test(p.ov.as as string) ? 'middle_01_l' : 'middle_01_r', new THREE.Vector3())).applyQuaternion(this.frameQuat(p, new THREE.Quaternion()).invert());
    return { clip: p.ov.as as string, t: p.ov.t, land: this.landS(p), stepTo: p.stepTo, stepIn: p.stepIn, room: p.room, off: v.toArray() };
  }
  private readonly animF: Float32Array;
  /** The baked animation for the CPU poses (kinPose.ts). */
  private readonly anim: KinAnim;
  private readonly skel: Skeleton;
  private readonly poseData: Float32Array;
  private readonly poseTex: THREE.DataTexture;
  private readonly clip: Record<string, KinManifest['clips'][number]>;
  private frameNo = 0;
  /** Foot IK and the other close-range layers (the viewer can turn them off). */
  ik = true;
  viewer: ViewerKin | null = null;
  /** Step 7c, tools: hold the viewer's clip at t seconds, optionally cross-faded into another clip by w. */
  viewerFix: { t: number; fade?: string; w?: number } | null = null;
  /** Step 7c, tools: draw the close poses with the pre-7c blend (the before/after of the noodle-arm fix). */
  legacyBlend = false;
  /** Step 7c: effects (chips, dust, splashes, ripples, bubbles). */
  readonly fx = new KinFx();
  /** Step 7e: fire (palms, fireballs, ground fires). */
  readonly fire: FireFx;
  fireMs = 0;
  /** Step 7c: ragdolls at once (others fall by clips), and this frame's ragdoll and pose CPU (ms). */
  static readonly MAX_RAGDOLLS = 20;
  ragdollMs = 0;
  fxMs = 0;
  ragdolls = 0;
  /** Step 7c: the drawn trunk's radius at axe height (m); per body, where to stand to chop and the strokes' frames. */
  trunkR = 0.17;
  private readonly chopPl: Placement[] = [];
  private readonly strokes = new Map<string, number[]>();
  readonly selected = new Set<number>();
  /** Step 14d: people standing on a Watch Tower's platform: drawn there (the tower's middle, at the deck's height). */
  /** The Food web: traders with their shoulder poles, and who spears fish (main sets them each frame). */
  readonly yokes = new Set<number>();
  spears: ReadonlySet<number> = new Set();
  readonly perched = new Map<number, { dir: THREE.Vector3; groundM: number; face?: THREE.Vector3; row?: Row }>();
  /** Step 14c: people in the fog of war (enemies the player cannot see): not drawn, not clickable. */
  readonly hidden = new Set<number>();
  /** Step 159: people under a Mist Veil (id -> whether they are the player's own: those stay, half gone; others fade away). */
  readonly veiled = new Map<number, boolean>();
  /** Those called by Call of Kin (id -> callFx.ts calledGlow): her tribe's signs spread over them. */
  readonly called = new Map<number, number>();
  /** Step 164: people with War Fever, and how far its paint is drawn and cooled (warRun.ts paintAt). */
  readonly fevered = new Map<number, number>();
  /** Those with Sky Spear's lightning in them, and how strongly their bones show (0..1). */
  readonly zapped = new Map<number, number>();
  /** Step 170: in a Night Drake's jaws (id -> where their feet are, how they lie, how much of them is left 1..0). */
  readonly held = new Map<number, { p: THREE.Vector3; q: THREE.Quaternion; k: number }>();
  /** Step 166: on a Spirit Step (id -> how much they are light, and are there at all, 0..1). */
  readonly stepping = new Map<number, Stepping>();
  /** Step 165: a Shadow Host's warriors (id -> the player's own, seconds since they rose): the player's own are drawn as shadows. */
  /** (y: how deep in the ground it still stands (m, 0 or less), veil: what its colours are read from; hostRun.ts shadeNow.) */
  readonly shades = new Map<number, { own: boolean; t: number; y: number; veil: number }>();
  /** Step 14a: other selected people drawn elsewhere (the Spiritcallers), ringed with the Kin each frame. */
  extraRings: readonly { feet: THREE.Vector3; dir: THREE.Vector3; tribe: number; scale: number }[] = [];
  /** Step 9a: whether a tree (index) lies fallen (set by main from the rules' wood state). */
  treeFallen: (t: number) => boolean = () => false;
  /** Stats for the overlay: people per level, draws, triangles, CPU ms. */
  stats = { posed: 0, close: 0, mid: 0, far: 0, standIns: 0, draws: 0, triangles: 0, animMs: 0, poseMs: 0, ragdolls: 0, ragdollMs: 0, fxMs: 0, fx: 0 };
  private readonly v = new THREE.Vector3();
  /** Step 7c: the crowd pose compute pass (WebGPU only) and this frame's jobs. */
  private gpu: ReturnType<typeof poseCompute> | null = null;
  private jobN = 0;
  private readonly slotOf = new Map<Person, number>();

  constructor(private readonly a: KinAssets, private readonly ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'kin';
    this.manifest = a.manifest;
    this.clip = Object.fromEntries(a.manifest.clips.map((c) => [c.name, c]));
    const nb = a.manifest.bodies.length;
    const F = a.manifest.framesPerBody;
    // Baked animation: x = body * 76 + bone * 2 (+0 turn, +1 shift), y = frame row; half floats as stored.
    const tex = new Uint16Array(nb * TEX_W * F * 4);
    this.animF = new Float32Array(a.animHalf.length);
    for (let i = 0; i < a.animHalf.length; i++) this.animF[i] = halfToFloat(a.animHalf[i]);
    this.anim = { data: this.animF, framesPerBody: a.manifest.framesPerBody, parents: a.manifest.bones.map((b) => b.parent), heads: a.manifest.bodies.map((b) => b.head) };
    this.skel = skeleton(a.manifest.bones);
    // Step 7c: tool strokes per body: the chop's impact (and where to stand for it), hammer and digging-stick blows.
    {
      const wr = this.skel.B['wrist.R'];
      const M = a.manifest;
      M.bodies.forEach((bd, body) => {
        const tips = (bd as unknown as { tips: Record<string, number[]> }).tips;
        const c = M.clips.find((x) => x.name === 'chop');
        const h = M.clips.find((x) => x.name === 'hammer');
        const d = M.clips.find((x) => x.name === 'dig');
        if (!tips || !c || !h || !d) return;
        const pl = chopPlacement(tipTrack(this.anim, body, c.start, c.frames, wr, tips.axe), this.trunkR);
        this.chopPl[body] = pl;
        this.strokes.set('chop/' + body, [pl.frame]);
        const ht = tipTrack(this.anim, body, h.start, h.frames, wr, tips.axe);
        const hMin = Math.min(...ht.map((q) => q[1]));
        this.strokes.set('hammer/' + body, lowPoints(ht, hMin + 0.08));
        this.strokes.set('dig/' + body, lowPoints(tipTrack(this.anim, body, d.start, d.frames, wr, tips.stick), 0.12));
      });
    }
    for (let b = 0; b < nb; b++)
      for (let r = 0; r < F; r++)
        for (let k = 0; k < BONES; k++) {
          const src = ((b * F + r) * BONES + k) * 8;
          const dst = (r * nb * TEX_W + b * TEX_W + k * 2) * 4;
          tex.set(a.animHalf.subarray(src, src + 8), dst);
        }
    const anim = new THREE.DataTexture(tex, nb * TEX_W, F, THREE.RGBAFormat, THREE.HalfFloatType);
    anim.magFilter = anim.minFilter = THREE.NearestFilter;
    anim.generateMipmaps = false;
    anim.needsUpdate = true;
    anim.name = 'kin-anim';
    this.poseData = new Float32Array(TEX_W * MAX_POSED * 4 + TEX_W * 4);
    this.poseTex = new THREE.DataTexture(this.poseData, TEX_W, MAX_POSED + 1, THREE.RGBAFormat, THREE.FloatType);
    this.poseTex.magFilter = this.poseTex.minFilter = THREE.NearestFilter;
    this.poseTex.generateMipmaps = false;
    this.poseTex.needsUpdate = true;
    // Step 7c: the crowd's poses from the compute pass (WebGPU); the WebGL2 fallback blends rows in the shader.
    if (a.gpuPose) this.gpu = poseCompute(a, anim);
    const crowd = kinMaterial(a, anim, this.poseTex, false, this.gpu?.read ?? null);
    const posed = kinMaterial(a, anim, this.poseTex, true);
    for (let b = 0; b < nb; b++) {
      const row: Batch[] = [];
      for (let slot = 0; slot < 4; slot++) {
        const lod = Math.max(0, slot - 1);
        const bt = this.makeBatch(b, lod, slot === 0 ? posed : crowd, `kin-${b}-${slot}`, false);
        row.push(bt);
      }
      this.batches.push(row);
      const sb = this.makeBatch(b, 2, crowd, `kin-shadow-${b}`, true);
      sb.mesh.layers.set(SHADOW_LAYER);
      sb.mesh.layers.enable(FIRE_SHADOW_LAYER); // step 8: the campfire's shadow too
      sb.mesh.receiveShadow = false;
      this.shadowBatches.push(sb);
      const nl = this.manifest.bodies[b].lods.length;
      if (nl >= 18) {
        const rows: Batch[][] = [], shadows: Batch[] = [];
        for (let r = 0; r < 5; r++) {
          // The gear draws before the bodies (renderOrder -1): body pixels under a robe, mantle or shield fail the depth
          // test instead of being shaded and then covered. The close crowd wears the middle detail (the posed nearest the full).
          const row = [0, 1, 2, 3].map((slot) => this.makeBatch(b, 3 + 3 * r + [0, 1, 1, 2][slot], slot === 0 ? posed : crowd, `gear-${b}-${r + 1}-${slot}`, false));
          for (const g of row) g.mesh.renderOrder = -1;
          rows.push(row);
          const gs = this.makeBatch(b, 3 + 3 * r + 2, crowd, `gear-shadow-${b}-${r + 1}`, true);
          gs.mesh.layers.set(SHADOW_LAYER);
          gs.mesh.layers.enable(FIRE_SHADOW_LAYER);
          gs.mesh.receiveShadow = false;
          shadows.push(gs);
        }
        this.gearBatches.push(rows);
        this.gearShadow.push(shadows);
      }
    }
    // Far: a simple figure per person in the tribe's colour (planet zoom).
    const fig = new THREE.CapsuleGeometry(0.2, 1.3, 3, 8, 1);
    fig.translate(0, 0.86, 0);
    const figMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0 });
    this.standIns = new THREE.InstancedMesh(fig, figMat, CAP);
    // Not DynamicDrawUsage: in three r187 WebGPU that re-uploads the whole buffer on every draw of every pass (Attributes.js), ~20 MB a frame (step 7b2). needsUpdate uploads it once when it changes.
    this.standIns.frustumCulled = false;
    this.standIns.castShadow = true;
    this.standIns.receiveShadow = true;
    this.standIns.setColorAt(0, new THREE.Color(1, 1, 1));
    this.standIns.count = 0;
    this.standIns.name = 'kin-standins';
    this.group.add(this.standIns);
    // Selection: a ring in the tribe's colour on the ground (step 7b2: bolder, a bright band with a soft glow out).
    const ring = new THREE.RingGeometry(0.4, 0.72, 48, 1);
    ring.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const ruv = (tsl as any).uv();
    const rr = length(ruv.sub(0.5)).mul(2);
    // rr runs 0.4/0.72 ... 1 across the ring's square: the band 0.6-0.82, a glow fading out to the edge.
    ringMat.opacityNode = max(smoothstep(0.58, 0.64, rr).mul(smoothstep(0.86, 0.8, rr)), smoothstep(1.0, 0.8, rr).mul(smoothstep(0.55, 0.65, rr)).mul(0.35));
    ringMat.polygonOffset = true;
    ringMat.polygonOffsetFactor = -4;
    ringMat.polygonOffsetUnits = -4;
    this.rings = new THREE.InstancedMesh(ring, ringMat, CAP);
    this.rings.frustumCulled = false;
    this.rings.setColorAt(0, new THREE.Color(1, 1, 1));
    this.rings.count = 0;
    this.rings.layers.set(CUTOUT_LAYER);
    this.rings.name = 'kin-selection';
    // The ring geometry's uv runs across the ring (RingGeometry: uv from the outer square); use radius instead.
    this.group.add(this.rings);
    // Move target: a faint ring where Kin were sent, shrinking and fading over 1.6 s.
    const mk = new THREE.RingGeometry(0.55, 0.7, 48, 1);
    mk.rotateX(-Math.PI / 2);
    const mkMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, color: 0xf0e1be });
    mkMat.opacityNode = this.markerOpacity;
    mkMat.polygonOffset = true;
    mkMat.polygonOffsetFactor = -4;
    mkMat.polygonOffsetUnits = -4;
    this.marker = new THREE.Mesh(mk, mkMat);
    this.marker.layers.set(CUTOUT_LAYER);
    this.marker.name = 'kin-move-target';
    this.marker.visible = false;
    this.group.add(this.marker);
    this.group.add(this.fx.group);
    this.fire = new FireFx((x, y, z) => this.ground(x, y, z));
    this.group.add(this.fire.group);
  }

  /** Step 198: told of feet and tools as they strike near the camera (their sounds), and whose tool it is. */
  heard: ((what: 'step' | 'wade' | 'hammer' | 'dig', at: THREE.Vector3, id: number) => void) | null = null;

  /** Shows the move-target marker at a ground point (world). */
  markTarget(at: THREE.Vector3): void {
    const up = at.clone().normalize();
    this.marker.position.copy(up).multiplyScalar(R + this.ground(up.x, up.y, up.z) + 0.04);
    this.marker.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
    this.markerT = 0;
    this.marker.visible = true;
  }

  private makeBatch(body: number, lod: number, mat: THREE.Material, name: string, shadow: boolean): Batch {
    const m = this.a.manifest;
    const L = m.bodies[body].lods[lod];
    const geom = new THREE.InstancedBufferGeometry();
    geom.setIndex(new THREE.BufferAttribute(this.a.indices.slice(L.iOff, L.iOff + L.iCount), 1));
    const data = new Float32Array(L.vCount * V_STRIDE);
    const F = m.floatsPerVertex;
    for (let v = 0; v < L.vCount; v++) {
      const s = (L.vOff + v) * F;
      const o = v * V_STRIDE;
      data.set(this.a.vertices.subarray(s, s + 14), o);
      for (let k = 0; k < 4; k++) {
        data[o + 14 + k] = this.a.bones[(L.vOff + v) * 8 + k];
        data[o + 18 + k] = this.a.bones[(L.vOff + v) * 8 + 4 + k] / 255;
      }
    }
    const ib = new THREE.InterleavedBuffer(data, V_STRIDE);
    let off = 0;
    for (const [nm, n] of [['position', 3], ['normal', 3], ['uv', 2], ['kA', 4], ['kS', 2], ['bI', 4], ['bW', 4]] as const) {
      geom.setAttribute(nm, new THREE.InterleavedBufferAttribute(ib, n, off));
      off += n;
    }
    const inst = new THREE.InstancedInterleavedBuffer(new Float32Array(CAP * INST_STRIDE), INST_STRIDE, 1);
    // Not DynamicDrawUsage: in three r187 WebGPU that re-uploads the whole buffer on every draw of every pass (Attributes.js), ~20 MB a frame (step 7b2). needsUpdate uploads it once when it changes.
    INST.forEach((nm, k) => geom.setAttribute(nm, new THREE.InterleavedBufferAttribute(inst, 4, k * 4)));
    geom.instanceCount = 0;
    const mesh = new THREE.Mesh(geom, mat);
    mesh.frustumCulled = false;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    // Layer 0: the bodies are in the ambient-occlusion depth (contact shading where they stand).
    mesh.layers.set(0);
    mesh.name = name;
    mesh.visible = false;
    this.group.add(mesh);
    return { mesh, geom, inst, n: 0, triangles: L.iCount / 3 };
  }

  /** Sun direction and colour (for the skin's wrap light). */
  setSun(dir: THREE.Vector3, colour: THREE.Color): void {
    uSunDir.value.copy(dir);
    uSunCol.value.copy(colour);
  }

  /** People this frame: from the rules (interpolated between ticks) and the viewer's person. */
  /** Step 22: the person under the cursor (outlined); -1 none. */
  hoverId = -1;
  /** Step 22: the tribe a person is drawn in (a disguised Shade: the tribe it poses as); -1 unknown. */
  drawnTribe(id: number): number {
    const p = this.people.get(id);
    return p ? p.drawTribe : -1;
  }
  /** Step 9b: a birth: people standing near (within r m of a world point) sometimes wave (1 in 2). */
  waveNear(at: THREE.Vector3, r: number): void {
    for (const p of this.people.values()) {
      if (p.ov || p.ust !== ALIVE || p.speed > 0.3 || kneels(p.wor) || p.feet.distanceToSquared(at) > r * r) continue;
      if (Math.random() < 0.5) p.ov = { name: 'wave', t: Math.random() * 0.4 };
    }
  }

  update(units: readonly Unit[], tick: number, alpha: number, camera: THREE.Camera, dt: number): void {
    const t0 = performance.now();
    this.frameNo++;
    this.markerT += dt;
    this.marker.visible = this.markerT < 1.6;
    if (this.marker.visible) {
      this.markerOpacity.value = 0.55 * (1 - this.markerT / 1.6);
      this.marker.scale.setScalar(1.25 - 0.4 * smooth(0, 1.6, this.markerT));
    }
    const S = SPHERE_UNITS;
    this.alpha = alpha;
    this.lastDt = dt;
    this.palmLights = this.reservedLights;
    for (const u of units) {
      let p = this.people.get(u.id);
      if (!p) {
        const look = kinLook(u.appearance);
        const d = new THREE.Vector3(u.p[0] / S, u.p[1] / S, u.p[2] / S);
        const h = new THREE.Vector3(u.h[0], u.h[1], u.h[2]).normalize();
        p = this.newPerson(u.id, look, u.tribe, d, h);
        p.lastTick = tick;
        this.people.set(u.id, p);
      }
      if (p.lastTick !== tick) {
        p.p0.copy(p.p1);
        p.h0.copy(p.h1);
        p.p1.set(u.p[0] / S, u.p[1] / S, u.p[2] / S);
        p.h1.set(u.h[0], u.h[1], u.h[2]).normalize();
        p.lastTick = tick;
      }
      this.takeRules(p, u, tick, alpha);
      this.takeRole(p, u);
      this.takeWar(p, u);
      p.running = u.running && !u.sneak;
      this.worship(p, u, tick, dt);
      if (p.cheerTo > this.lookClock) this.cheer(p, u);
      // (Step 225: someone kneeling to their Shaman has left the talk, as far as anyone sees.)
      const devout = facesHer(p.wor);
      if (u.speaking && !p.speaking && !devout) {
        p.turns++;
        // Step 7c: a turn sometimes opens with a gesture: pointing (1 in 4) or a burst of joy (1 in 12).
        const r = Math.random();
        if (!p.ov && p.ust === ALIVE) p.ov = r < 0.25 ? { name: 'point', t: 0 } : r < 0.33 ? { name: 'celebrate', t: 0 } : null;
      }
      // Joining a talk: a wave now and then (1 in 3).
      if (u.group && !p.group && !devout && !p.ov && p.ust === ALIVE && Math.random() < 0.33) p.ov = { name: 'wave', t: 0 };
      p.group = devout ? 0 : u.group;
      p.speaking = u.speaking && !devout;
      p.listenTo = u.listenTo;
      const veil = this.veiled.get(u.id);
      if (veil !== undefined) p.veilOwn = veil;
      p.veilW = Math.max(0, Math.min(1, p.veilW + (veil !== undefined ? dt / 0.9 : -dt / (u.swing >= 0 ? 0.25 : 0.8))));
      p.feverW = this.fevered.get(u.id) ?? 0;
      p.sickW = Math.max(0, Math.min(1, p.sickW + (p.sick ? dt / 1.2 : -dt / 1.5)));
      p.seen = this.frameNo;
      p.dir.copy(p.p0).lerp(p.p1, alpha).normalize();
      const nh = this.v.copy(p.h0).lerp(p.h1, alpha);
      if (nh.lengthSq() < 1e-6) nh.copy(p.h1);
      nh.addScaledVector(p.dir, -nh.dot(p.dir)).normalize();
      const prevHead = this.wasHead.copy(p.head);
      p.head.copy(nh);
      // Step 16a: aboard a canoe or balloon they face along it.
      const perch = this.perched.get(u.id), toFace = p.vesselFace ?? perch?.face ?? (p.stance === 'kneel' ? p.faceTo : null);
      if (toFace) {
        const f = toFace.clone().sub(p.dir.clone().multiplyScalar(R));
        f.addScaledVector(p.dir, -f.dot(p.dir));
        if (f.lengthSq() > 1e-4) p.head.copy(f.normalize());
      }
      if (facesHer(p.wor)) {
        const f = this.worshipV.copy(p.worAt).addScaledVector(p.dir, -p.worAt.dot(p.dir));
        if (f.lengthSq() > 1e-4) p.head.copy(f.normalize());
      } else if (p.worHead) p.head.copy(p.worHead).addScaledVector(p.dir, -p.worHead.dot(p.dir)).normalize();
      // Step 58: turns ease in and out (about 0.2 s), so someone the rules turn round in one tick never snaps.
      if (p.ust === ALIVE) {
        const ph = this.easedHead.copy(prevHead).addScaledVector(p.dir, -prevHead.dot(p.dir));
        if (ph.lengthSq() > 1e-8) {
          ph.normalize();
          const ang = Math.acos(Math.max(-1, Math.min(1, ph.dot(p.head))));
          if (ang > 1e-3) {
            const sgn = this.turnV.copy(ph).cross(p.head).dot(p.dir) >= 0 ? 1 : -1;
            const step = ang * (1 - Math.exp(-dt * TURN_EASE));
            // (Step 225: on their knees they come round slowly.)
            ph.applyAxisAngle(p.dir, sgn * (kneels(p.wor) ? Math.min(step, dt * 0.7) : step));
            p.head.copy(ph);
          }
        }
      }
      // Ground speed (m/s), smoothed; turn rate (rad/s).
      const sp = p.p1.distanceTo(p.p0) * R * 10;
      // Step 207: running in to a fight they stop dead: down into the guard, not left on one leg as the stride dies away.
      p.speed += (sp - p.speed) * Math.min(1, dt * (p.inFight && sp < 0.05 ? 26 : 8));
      const turn = Math.atan2(this.turnV.copy(prevHead).cross(p.head).dot(p.dir), prevHead.dot(p.head)) / Math.max(1e-3, dt);
      p.turnRate += (turn - p.turnRate) * Math.min(1, dt * 6);
      // Step 238: it is the vessel that moves and turns, not their feet.
      if (perch) p.speed = p.turnRate = 0;
      // Dancers go round the Campfire in the rules, at the dance clip's own pace.
      p.ring = u.act === DO_DANCE && u.acting && u.hearth !== 0;
      if (p.ring) p.speed = p.turnRate = 0;
    }
    for (const [id, p] of this.people) {
      if (p.seen !== this.frameNo && id >= 0) this.people.delete(id);
      else if (id <= DUMMY_ID0) this.dummyFrame(p, dt);
    }
    // The viewer's person (id -1).
    if (this.viewer) {
      const v = this.viewer;
      let p = this.people.get(-1);
      const d = new THREE.Vector3(v.dir[0], v.dir[1], v.dir[2]).normalize();
      const h = new THREE.Vector3(v.heading[0], v.heading[1], v.heading[2]);
      h.addScaledVector(d, -h.dot(d)).normalize();
      if (!p) {
        p = this.newPerson(-1, v.look, v.tribe, d, h);
        this.people.set(-1, p);
      }
      p.look = v.look;
      p.tribe = v.tribe;
      p.role = p.drawRole = v.role ?? 0;
      p.drawTribe = v.tribe;
      // Turning the viewer's person (its facing) turns it on the spot, like a Kin in the game.
      const turn = Math.atan2(p.head.clone().cross(h).dot(d), p.head.dot(h)) / Math.max(1e-3, dt);
      p.turnRate += (turn - p.turnRate) * Math.min(1, dt * 6);
      p.dir.copy(d);
      p.head.copy(h);
      p.speed = v.speed;
      p.running = v.speed > 1.9;
      p.carrying = v.carrying;
      p.seen = this.frameNo;
    } else this.people.delete(-1);

    // Animation state and detail level per person.
    const cam = camera.position;
    if (this.struckSeen > tick) this.struckSeen = -1; // (another match)
    let seen = this.struckSeen;
    for (const h of this.struck) {
      if (h.at <= this.struckSeen || tick - h.at > 4) continue;
      seen = Math.max(seen, h.at);
      const to = this.people.get(h.to), from = this.people.get(h.from);
      const by = from ?? this.shamans?.fighter(h.from);
      if (to && by) this.hit(to, by, h.shove, cam);
      else if (by) this.hitShaman(h.to, by, cam);
    }
    this.struckSeen = seen;
    let list = [...this.people.values()];
    let tRag = 0;
    let tFire = 0;
    this.ragdolls = 0;
    this.movingWas = this.moving;
    this.moving = 0;
    for (const p of list) {
      // Step 77: on the Lowest preset someone drawn as a far figure last frame animates every 4th frame (with the
      // time saved up), keeping only its place on the ground in between. Far figures show no pose, so nothing changes.
      let pdt = dt;
      if (this.thinFar && p.wasFar && p.id >= 0 && !p.lift && !p.sink && !p.tumble) {
        p.farDt = (p.farDt ?? 0) + dt;
        if ((this.frameNo + p.id) % 4 !== 0) {
          p.feet.copy(p.dir).multiplyScalar(R + p.groundM);
          continue;
        }
        pdt = p.farDt;
      }
      p.farDt = 0;
      const perch = this.perched.get(p.id);
      if (perch) {
        p.dir.copy(perch.dir);
        p.groundM = perch.groundM;
      } else p.groundM = this.ground(p.dir.x, p.dir.y, p.dir.z);
      this.chopStance(p, pdt);
      p.feet.copy(p.dir).multiplyScalar(R + p.groundM);
      // Step 207: stopped by a fireball, then making up the ground they lost.
      if (p.braceT < BRACE_END) {
        p.braceT += pdt;
        const lag = (1 - smooth(0.62, BRACE_END, p.braceT)) * smooth(0, 0.12, p.braceT), was = p.speed;
        if (p.ust !== ALIVE || p.braceAt.distanceTo(p.dir) * R > 4) p.braceT = 9;
        else {
          p.feet.lerp(this.stepV.copy(p.braceAt).multiplyScalar(R + p.groundM), lag);
          const d = this.stepV.copy(p.feet).normalize();
          p.feet.copy(d).multiplyScalar(R + this.ground(d.x, d.y, d.z));
          if (p.braceT > 0.62) p.speed = was * 1.45;
        }
        this.animate(p, pdt);
        p.speed = was;
      } else this.animate(p, pdt);
      // Step 7c: thrown (no ragdoll) lifts on its arc; drowning sinks.
      if (p.lift || p.sink) p.feet.addScaledVector(p.dir, p.lift - p.sink);
      if (p.ust === DROWNED && this.pools.length) this.sweep(p);
      // Spirit Step: down through the water, and up out of it.
      const through = this.stepping.get(p.id);
      if (through?.y) p.feet.addScaledVector(p.dir, through.y);
      // Shadow Host: up out of its pool, and down into its own shadow.
      const deep = this.shades.get(p.id)?.y ?? 0;
      if (deep) p.feet.addScaledVector(p.dir, deep);
      if (through?.leap && p.ov?.as !== 'jump' && p.ust === ALIVE && this.isNew(p)) p.ov = { name: 'wave', t: 0, as: 'jump', dur: 0.8 };
      this.stepInto(p, pdt, cam);
      // Step 25b: a blow's jolt (about 8 cm, gone in 0.2 s).
      if (p.jolt > 0) {
        p.feet.addScaledVector(p.joltDir, 0.08 * p.jolt * p.jolt);
        p.jolt = Math.max(0, p.jolt - pdt / 0.2);
      }
      // Feather Walk: float about 40 cm up, bobbing gently; over water, above the sea.
      p.floatM += ((p.floating ? 0.4 + 0.06 * Math.sin(performance.now() / 400 + p.id) : 0) - p.floatM) * Math.min(1, pdt * 4);
      if (p.floatM > 0.005) {
        if (p.floating && p.groundM < 0) p.feet.addScaledVector(p.dir, -p.groundM);
        p.feet.addScaledVector(p.dir, p.floatM);
      }
      const tr = performance.now();
      this.ragdoll(p, pdt, cam);
      this.effects(p, pdt, cam);
      tRag += performance.now() - tr;
      if (p.role) {
        const tf2 = performance.now();
        this.roleFx(p, pdt, cam);
        tFire += performance.now() - tf2;
      }
    }
    const tf3 = performance.now();
    this.fire.update(dt, camera);
    this.fireMs = tFire + performance.now() - tf3;
    const tf = performance.now();
    this.fx.update(dt, this.ground);
    this.fxMs = performance.now() - tf;
    this.ragdollMs = tRag;
    // Step 8: people inside their Huts are not drawn (and don't take close-detail slots).
    list = list.filter((p) => p.fadeMul > 0.002);
    let poseMs = 0;
    // Nearest first: the closest MAX_POSED get the close treatment.
    const dist = this.distOf;
    dist.clear();
    for (const p of list) dist.set(p, (p.camM = p.feet.distanceTo(cam)));
    // (The distance kept on the person: a sort asks for it thousands of times.)
    list.sort((x, y) => x.camM - y.camM);
    for (const row of [...this.batches, ...this.gearBatches.flat()]) for (const b of row) b.n = 0;
    for (const b of [...this.shadowBatches, ...this.gearShadow.flat()]) b.n = 0;
    let posedN = 0;
    const counts = { posed: 0, close: 0, mid: 0, far: 0, standIns: 0 };
    this.jobN = 0;
    this.slotOf.clear();
    const sm = this.standIns.instanceMatrix.array as Float32Array;
    let nStand = 0;
    let nRing = 0;
    const ringM = this.rings.instanceMatrix.array as Float32Array;
    const col = new THREE.Color();
    // The close level's edge: 30 m, or nearer when more than MAX_CLOSE people are inside it (eased, so it doesn't pop).
    const crowdEdge = list.length > this.closeMax ? (dist.get(list[this.closeMax]) as number) / (1 + LOD_BAND) : Infinity;
    const want = Math.max(CLOSE_MIN_M, Math.min(KIN_LOD_DIST[0], crowdEdge));
    this.closeEdge = this.closeEdge < 0 ? want : this.closeEdge + (want - this.closeEdge) * Math.min(1, dt * 2);
    const lodDist = [this.closeEdge, KIN_LOD_DIST[1], this.crowdFar];
    // Step 13a: the near detail's edge: 25 m, or nearer when more than NEAR_MAX new people are inside it (eased).
    let newN = 0;
    if (this.newView) {
      let k = 0, at = Infinity;
      for (const p of list) if (this.isNew(p) && ++k > this.nearMax) { at = dist.get(p) as number; break; }
      const wantN = Math.max(3, Math.min(NEAR_M, at - FADE_M / 2));
      this.nearEdge += (wantN - this.nearEdge) * Math.min(1, dt * 3);
      this.newView.begin(dt);
      // The view's frustum: people out of sight draw only their shadow copy (the crowd mesh is the heavy one).
      camera.updateMatrixWorld();
      const cam = camera as THREE.PerspectiveCamera;
      this.frus.setFromProjectionMatrix(this.frusM.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), cam.coordinateSystem, cam.reversedDepth);
      this.newMs = { crowd: 0, props: 0, falls: 0 };
    }
    this.around = list;
    this.lookClock += dt;
    for (const p of list) {
      if (this.hidden.has(p.id)) continue;
      const d = dist.get(p) as number;
      // Level and cross-fade.
      let lod = 3;
      for (let k = 0; k < lodDist.length; k++) if (d < lodDist[k] * (1 + LOD_BAND)) {
        lod = k;
        break;
      }
      const forced = p.id === -1 ? (this.viewer && this.viewer.lod >= 0 ? this.viewer.lod : -1) : -1;
      const levels = this.lvSlots;
      let nLv = 1;
      if (forced >= 0) this.setLv(0, forced, 1, 0);
      else {
        const edge = lodDist[Math.min(lod, 2)];
        if (lod < 3 && d > edge * (1 - LOD_BAND)) {
          const f = (d - edge * (1 - LOD_BAND)) / (2 * edge * LOD_BAND);
          this.setLv(0, lod, 1 - f, 0);
          this.setLv(1, lod + 1, 1 - f, 1);
          nLv = 2;
        } else this.setLv(0, lod, 1, 0);
      }
      // (Their turn: only the old figures and the ring round someone chosen need it here.)
      const q = this.drawQ, ringed = this.selected.has(p.id);
      if (ringed) this.frameQuat(p, q);
      // Step 13a: Kin and the first three warriors are the new people (out to the stand-ins' distance).
      if (this.newView && forced < 0 && d < lodDist[2] && this.isNew(p)) {
        const nearW = newN < this.nearMax + 2 ? Math.max(0, Math.min(1, (this.nearEdge + FADE_M / 2 - d) / FADE_M)) : 0;
        if (nearW > 0) newN++;
        if (this.drawNew(p, d, nearW)) {
          counts.close++;
          nLv = 0;
        }
      }
      if (nLv && !ringed) this.frameQuat(p, q);
      for (let li = 0; li < nLv; li++) {
        const [l, fade, other] = levels[li];
        if (l === 3) {
          // Stand-in figure.
          if (nStand >= CAP) continue;
          const m = this.standM.compose(p.feet, q, this.standS.set(1, p.look.man ? 1 : 0.94, 1));
          m.toArray(sm, nStand * 16);
          // The hide's brown and the tribe's dye, about half each (step 108: more dye, as the shoulders and heads show it).
          this.standIns.setColorAt(nStand, col.set(TRIBE_DYES[p.drawTribe]).lerp(STANDIN_HIDE, 0.45));
          nStand++;
          counts.standIns++;
          continue;
        }
        let slot = l + 1;
        const wantsPose = l === 0 && (p.id === -1 ? true : posedN < MAX_POSED) && (this.ik || p.id === -1);
        if (wantsPose && posedN < MAX_POSED) slot = 0;
        const b = this.batches[p.look.body][slot];
        if (b.n >= CAP) continue;
        let iA: number[];
        if (slot === 0) {
          const row = posedN++;
          const tp = performance.now();
          this.pose(p, row, p.id === -1 ? (this.viewer?.ik ?? true) : this.ik, list);
          poseMs += performance.now() - tp;
          iA = this.iMain;
          iA[0] = row; iA[1] = p.spring.x; iA[2] = p.spring.y; iA[3] = p.spring.z;
          counts.posed++;
        } else {
          iA = this.iMain;
          iA[0] = this.slot(p); iA[1] = p.rowB; iA[2] = p.blend; iA[3] = 0;
          if (l === 0) counts.close++;
          else if (l === 1) counts.mid++;
          else counts.far++;
        }
        const fv = p.fadeMul < 0.999 && nLv === 1 ? Math.max(0.001, p.fadeMul * 0.999) : fade + other;
        this.write(b, p, q, iA, fv);
        // Step 7e: the gear over the body, same pose.
        if (p.drawRole > 0 && this.gearBatches.length) {
          const g = this.gearBatches[p.look.body][p.drawRole - 1][slot];
          if (g.n < CAP) this.write(g, p, q, iA, fv);
        }
      }
      p.wasFar = lod === 3 && forced < 0;
      // Shadows: everyone from the far mesh (stand-ins cast their own). Step 77: none with the sun's shadows off.
      if (this.shadowsOn && (lod < 3 || forced >= 0) && nLv > 0) {
        const sb = this.shadowBatches[p.look.body];
        const iS = this.iShadow;
        iS[0] = this.slot(p); iS[1] = p.rowB; iS[2] = p.blend; iS[3] = 0;
        if (sb.n < CAP) this.write(sb, p, q, iS, p.fadeMul < 0.999 ? Math.max(0.001, p.fadeMul * 0.999) : 1);
        if (p.drawRole > 0 && this.gearShadow.length) {
          const gs = this.gearShadow[p.look.body][p.drawRole - 1];
          if (gs.n < CAP) this.write(gs, p, q, iS, p.fadeMul < 0.999 ? Math.max(0.001, p.fadeMul * 0.999) : 1);
        }
      }
      if (this.selected.has(p.id) && nRing < CAP) {
        const up = this.v.copy(p.dir);
        const m = new THREE.Matrix4().compose(p.feet.clone().addScaledVector(up, 0.04), q, new THREE.Vector3(1, 1, 1));
        m.toArray(ringM, nRing * 16);
        this.rings.setColorAt(nRing, col.set(TRIBE_DYES[p.tribe]).lerp(new THREE.Color(1, 0.96, 0.85), 0.3).multiplyScalar(1.9));
        nRing++;
      }
    }
    this.standIns.count = nStand;
    this.standIns.instanceMatrix.needsUpdate = true;
    if (this.standIns.instanceColor) this.standIns.instanceColor.needsUpdate = true;
    for (const e of this.extraRings) {
      if (nRing >= CAP) break;
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), e.dir);
      new THREE.Matrix4().compose(e.feet.clone().addScaledVector(e.dir, 0.04), q, new THREE.Vector3(e.scale, 1, e.scale)).toArray(ringM, nRing * 16);
      this.rings.setColorAt(nRing, col.set(TRIBE_DYES[e.tribe]).lerp(new THREE.Color(1, 0.96, 0.85), 0.3).multiplyScalar(1.9));
      nRing++;
    }
    this.rings.count = nRing;
    this.rings.instanceMatrix.needsUpdate = true;
    if (this.rings.instanceColor) this.rings.instanceColor.needsUpdate = true;
    if (posedN) {
      this.poseTex.needsUpdate = true;
    }
    if (this.gpu) {
      this.gpu.count.value = this.jobN;
      if (this.jobN) {
        this.gpu.jobs.clearUpdateRanges();
        this.gpu.jobs.addUpdateRange(0, this.jobN * 4);
        this.gpu.jobs.needsUpdate = true;
      }
    }
    let draws = 0, tris = 0;
    if (this.warmFrames > 0) {
      // The first frames draw every batch (and a stand-in and a ring) once, with one instance at the planet's centre,
      // out of sight: WebGPU builds each pipeline (main view, shadows, AO depth) while the game loads, not with a
      // ~250 ms hitch the first time a level or the stand-ins come into view.
      this.warmFrames--;
      for (const b of [...this.shadowBatches, ...this.batches.flat(), ...this.gearShadow.flat(), ...this.gearBatches.flat(2)])
        if (b.n === 0) {
          (b.inst.array as Float32Array).fill(0, 0, INST_STRIDE);
          (b.inst.array as Float32Array)[7] = 1;
          b.n = 1;
        }
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      if (nStand === 0) {
        this.standIns.setMatrixAt(0, zero);
        nStand = 1;
      }
      if (nRing === 0) {
        this.rings.setMatrixAt(0, zero);
        nRing = 1;
      }
      this.standIns.count = nStand;
      this.rings.count = nRing;
      this.marker.visible = true;
      this.markerOpacity.value = 0;
      this.newView?.warm();
    }
    if (this.newView) {
      this.morePeople?.(this.newView);
      const t1 = performance.now();
      this.newView.end();
      this.newMs.crowd += performance.now() - t1;
    }
    for (const b of [...this.shadowBatches, ...this.gearShadow.flat()]) this.finish(b);
    for (const row of [...this.batches, ...this.gearBatches.flat()])
      for (const b of row) {
        this.finish(b);
        if (b.n) {
          draws++;
          tris += b.n * b.triangles;
        }
      }
    if (nStand) draws++;
    if (this.newView) {
      draws += this.newView.stats.draws;
      tris += this.newView.stats.triangles;
    }
    this.stats = { ...counts, draws, triangles: tris, animMs: performance.now() - t0, poseMs, ragdolls: this.ragdolls, ragdollMs: this.ragdollMs, fxMs: this.fxMs, fx: this.fx.count };
  }

  private newPerson(id: number, look: KinLook, tribe: number, d: THREE.Vector3, h: THREE.Vector3): Person {
    return {
      id, look, tribe, p0: d.clone(), p1: d.clone(), h0: h.clone(), h1: h.clone(), dir: d.clone(), head: h.clone(), feet: new THREE.Vector3(), camM: 0,
      groundM: 0, speed: 0, turnRate: 0, carrying: false, running: false, runW: 0, group: 0, speaking: false, listenTo: 0,
      standName: ['idle-a', 'idle-b', 'idle-c'][look.idle], prevName: '', swapT: 9, turns: look.manner, lookAt: 0, lookT: 0, rest: newRest(), restSeen: -9, wor: newWorship(), worSee: { want: false, still: false, alarm: false }, worT: Math.random() * 0.5, worAt: d.clone(), worUp: false, worHead: null, worWas: h.clone(), guardTo: 0, foughtTo: 0, eyeOn: -1, eyeT: Math.random() * 3, look3: { x: 0, y: 0, z: 0 }, body: newLean(), speedWas: 0, ranS: 0, slope: { x: 0, z: 0, drop: 0 },
      nodT: -1 - look.nod * 3, laughT: -8 - look.idlePhase * 20, phase: 0, idleT: look.idlePhase * 10, mode: 'idle', modeT: 0, turnSign: 1,
      rowA: 0, rowB: 0, blend: 0, spring: new THREE.Vector3(), springV: new THREE.Vector3(), gaze: new THREE.Vector2(), lean: 0, lastTick: -1, seen: 0,
      prop: 0, logKind: 0, buck: false, carryVis: false, basket: false, ust: ALIVE, secLeft: 0, fallT: 0, knockFront: false, killed: false, from: d.clone(), land: d.clone(),
      act: 0, acting: false, actT: 0, face: d.clone(), swingTick: -1, reactTick: -1, reactAt: -1, reactKind: 0, hitTick: -1, jolt: 0, braceT: 9, braceAt: d.clone(), joltDir: new THREE.Vector3(), inFight: false, heed: -1, blowTo: null, griefTo: -1, griefAt: d.clone(), cheerTo: -1, cheerN: 0, blade: false, foeId: 0, planted: false, stepTo: 0, stepIn: 0, room: 0, clear: 0, blow: '', ov: null,
      wading: false, sick: false, tranced: false, swayed: 0, wadeW: 0, rate: 0.95 + Math.random() * 0.1, loopOff: Math.random() * 30,
      rag: null, ragQ: new THREE.Quaternion(), ragFeet: new THREE.Vector3(), tumble: null, wantTumble: null, drawnM: 0, tumbleCut: false, ragAcc: 0, wantRag: false, flyS: 0, windFly: 0, whirl: new THREE.Vector3(), gu: null, holdRow: 0,
      role: 0, disguisedAs: -1, drawRole: 0, drawTribe: tribe, stance: null, sneak: false, fire: 0, fireWant: 0, roleEv: null, tribeShift: 0, faceTo: null, vesselFace: null, lastPose: null, deadT: 1e3, deadDur: 0.3,
      lift: 0, floating: false, floatM: 0, sink: 0, fadeMul: 1, veilW: 0, veilOwn: true, feverW: 0, sickW: 0, eve: 0, eveStance: null, sitT: null, eveFade: 1, chopW: 0, evName: '', evF: -1, stepPh: 0, rippleT: 0,
      inside: false, uSneak: false, warSt: null, dummyHit: -1, converted: -2, work: 0, danceA: 0, ring: false, item: null,
    };
  }

  /** Local frame (x right, y up, z forward) to world. */
  private frameQuat(p: Person, out = new THREE.Quaternion()): THREE.Quaternion {
    const z = p.head;
    let y = p.dir;
    const x = this.fqX.crossVectors(y, z).normalize();
    if (p.swayed) { y = this.fqY.copy(y).addScaledVector(x, p.swayed).normalize(); x.crossVectors(y, z).normalize(); } // (under a Trance Song)
    const m = this.fqM.makeBasis(x, y, z);
    return out.setFromRotationMatrix(m);
  }
  private readonly fqX = new THREE.Vector3();
  private readonly fqY = new THREE.Vector3();
  private readonly wasHead = new THREE.Vector3();
  private readonly easedHead = new THREE.Vector3();
  private readonly turnV = new THREE.Vector3();
  private readonly fqM = new THREE.Matrix4();
  // Step 8 (fewer per-frame allocations, so fewer GC pauses): scratch for the draw loop.
  private readonly drawQ = new THREE.Quaternion();
  private readonly standM = new THREE.Matrix4();
  private readonly standS = new THREE.Vector3();
  private readonly iMain = [0, 0, 0, 0];
  private readonly iShadow = [0, 0, 0, 0];
  private readonly lvSlots: [number, number, number][] = [[0, 0, 0], [0, 0, 0]];
  private readonly distOf = new Map<Person, number>();
  private setLv(k: number, a: number, b: number, c: number): void {
    const l = this.lvSlots[k];
    l[0] = a; l[1] = b; l[2] = c;
  }

  /** Row (with the fraction to the next row) of a clip at time t (s); loops wrap, others hold their last frame. */
  private row(name: string, t: number, carry: boolean): number {
    // Step 7c: only the 7b2 clips have a carrying copy (named clip+carry).
    const c = (carry && this.clip[name + '+carry']) || this.clip[name];
    const f = t * this.manifest.fps;
    const fr = c.loop ? ((f % c.frames) + c.frames) % c.frames : Math.min(c.frames - 1.001, Math.max(0, f));
    return c.start + fr;
  }

  /**
   * Picks the clips: idle (one of three, each person at their own place in it), start, walk and run blended by speed
   * with one shared step phase (so feet don't slide: the phase runs at ground speed over the cycle's own speed), stop,
   * and turning on the spot.
   */
  private animate(p: Person, dt: number): void {
    const v = p.speed;
    const W = this.clip.walk, Rn = this.clip.run;
    // Walk or jog by the rules' gait (eased over 0.3 s, so a change never pops); each person's size scales the stride.
    p.runW = Math.max(0, Math.min(1, p.runW + (p.running ? dt : -dt) / 0.3));
    const wRun = smooth(0, 1, p.runW);
    // Step 10b: sneaking plays walk-up at its own speed (its cycle covers less ground than the walk's).
    const Wk = p.sneak ? this.clip['walk-up'] : W;
    let cycle = (Wk.frames / this.manifest.fps) * (1 - wRun) + (Rn.frames / this.manifest.fps) * wRun;
    // Each body's own stride: the same cycle covers more ground on longer legs.
    let natural = (Wk.speeds[p.look.body] * (1 - wRun) + Rn.speeds[p.look.body] * wRun) * p.look.stride;
    // Step 13a: the new people's gaits run at their own clips' measured speeds (walk 0.87, brisk 1.39, run 3.32 m/s).
    const NP = this.isNew(p) ? this.newView!.a.sexes[p.look.man ? 'man' : 'woman'].file.clips : null;
    if (NP) {
      const wk = NP[p.carrying ? 'carry-brisk' : gaitOf(p.drawRole, p.id, v < BRISK_FROM ? 'walk' : 'brisk')], rn = NP[p.carrying ? 'carry-run' : 'run'];
      cycle = clipSeconds(wk) * (1 - wRun) + clipSeconds(rn) * wRun;
      natural = (wk.speed * (1 - wRun) + rn.speed * wRun) * this.scaleOf(p);
    }
    const viewerClip = p.id === -1 && this.viewer ? this.viewer.clip : 'auto';
    p.modeT += dt;
    p.idleT += dt;
    // Talk layers' clocks: nods (speakers now and then, listeners more often), a laugh among listeners now and then.
    if (p.group && p.mode === 'idle') {
      p.nodT += dt;
      if (p.nodT > 0.6) p.nodT = -((p.speaking ? 2.2 : 1.4) + Math.random() * (p.speaking ? 3 : 2.5) * (0.6 + p.look.nod));
      p.laughT += dt;
      // Step 118: the new people laugh out loud, and it catches.
      if (p.laughT >= 0 && p.laughT < dt * 1.5 && !p.speaking && !p.ov && this.isNew(p)) {
        p.ov = { name: 'wave', t: 0, as: 'laugh', dur: 3.1 };
        for (const o of this.around) if (o !== p && o.group === p.group && !o.speaking && !o.ov && o.laughT < -1 && Math.random() < 0.55) o.laughT = -0.15 - Math.random() * 0.6;
      }
      if (p.laughT > 1.4 || (p.speaking && p.laughT > 0)) p.laughT = -(10 + Math.random() * 25);
      p.lookT -= dt;
    } else {
      p.nodT = Math.min(p.nodT, -0.5);
      p.laughT = Math.min(p.laughT, -3);
    }
    const c = p.carrying;
    const body = viewerClip === 'auto' && this.bodyRows(p, dt);
    p.eveFade = Math.max(0, Math.min(1, p.eveFade + (p.eve === EVE_INSIDE || p.inside ? -dt : dt) / 1.2));
    p.fadeMul *= this.stepping.get(p.id)?.there ?? 1; // step 166
    p.fadeMul *= p.eveFade * (p.veilOwn ? 1 : 1 - p.veilW); // step 159: enemies under a Mist Veil fade away
    if (body) return;
    if (viewerClip !== 'auto') {
      // The viewer holds one clip (gait clips play at the slider's speed).
      const clip = this.clip[viewerClip];
      // Step 7c: with the clip's prop in hand.
      p.prop = ({ axe: 1, club: 2, stick: 3 } as Record<string, number>)[(clip as { prop?: string }).prop ?? ''] ?? 0;
      const cs = clip.speeds[p.look.body];
      if (cs > 0) p.phase = (p.phase + (dt * Math.max(0.05, v / cs)) / (clip.frames / this.manifest.fps)) % 1;
      const t = cs > 0 ? p.phase * (clip.frames / this.manifest.fps) : p.idleT % ((clip.frames + 6) / this.manifest.fps);
      p.rowA = p.rowB = this.row(viewerClip, this.viewerFix ? this.viewerFix.t : t, c);
      p.blend = 0;
      if (this.viewerFix?.fade) {
        p.rowB = this.row(this.viewerFix.fade, this.viewerFix.t, c);
        p.blend = this.viewerFix.w ?? 0.5;
      }
      return;
    }
    // Step 7c: wading (eased) has its own clip, cycle and stride.
    p.wadeW = Math.max(0, Math.min(1, p.wadeW + (p.wading ? dt : -dt) / 0.4));
    const Wd = this.clip.wade;
    const wadeCycle = NP ? clipSeconds(NP.wade) : Wd.frames / this.manifest.fps, wadeNatural = NP ? NP.wade.speed * this.scaleOf(p) : Wd.speeds[p.look.body] * p.look.stride;
    const k = p.wadeW;
    if (v > 0.05) p.phase = (p.phase + (dt * (v / (natural * (1 - k) + wadeNatural * k))) / (cycle * (1 - k) + wadeCycle * k)) % 1;
    // Stopping: a settle step (the cycle runs on, slowing, to the next foot-down while the gait fades out).
    else if (p.mode === 'stop') p.phase = (p.phase + (dt * Math.max(0, 1 - p.modeT / 0.45)) / cycle) % 1;
    // Step 7e: the Shade sneaks (bent forward, a careful step).
    const walkRow = p.sneak ? this.row('walk-up', p.phase * (this.clip['walk-up'].frames / this.manifest.fps), c) : this.row('walk', p.phase * (W.frames / this.manifest.fps), c);
    // Step 7c: fleeing runs in panic.
    const runRow = this.row(p.act === DO_FLEE ? 'panic-run' : 'run', p.phase * (Rn.frames / this.manifest.fps), c);
    const wadeRow = this.row('wade', p.phase * wadeCycle, false);
    // Setting off and stopping blend one gait row with the standing one: whichever gait leads.
    const gaitA = wRun > 0.5 ? runRow : walkRow;
    const set = (m: Person['mode']): void => {
      p.mode = m;
      p.modeT = 0;
    };
    // Standing: talking (the speaker's clip changes with each turn), listening, or idle; a change fades over 0.6 s.
    const actName = this.actClip(p, dt);
    const want = actName ?? (kneels(p.wor) ? 'kneel' : p.stance) ?? (p.group
      ? p.speaking
        ? ['talk-a', 'talk-b', 'talk-c'][p.turns % 3]
        : ['listen-a', 'listen-b', 'listen-c'][(p.look.manner + p.group) % 3]
      : ['idle-a', 'idle-b', 'idle-c'][p.look.idle]);
    p.swapT += dt;
    if (want !== p.standName) {
      p.prevName = p.swapT < 0.6 ? p.prevName : p.standName;
      p.standName = want;
      p.swapT = 0;
    }
    const idleName = p.standName;
    // Step 25c: a fighter's small steps walk (no sliding feet) and its turns on the spot show sooner.
    const F = p.inFight;
    const goV = F ? 0.16 : 0.35, haltV = F ? 0.08 : 0.15, stopV = F ? 0.12 : 0.3, turnV = F ? 0.7 : 1.2;
    switch (p.mode) {
      case 'idle':
        if (v > goV) set('start');
        else if (Math.abs(p.turnRate) > turnV) {
          set('turn');
          p.turnSign = p.turnRate > 0 ? 1 : -1;
        }
        break;
      case 'start':
        if (p.modeT > 0.35) set('move');
        else if (v < haltV) set('idle');
        break;
      case 'move':
        if (v < stopV) set('stop');
        break;
      case 'stop':
        if (v > 0.6) set('move');
        else if (p.modeT > 0.45) set('idle');
        break;
      case 'turn':
        if (v > goV) set('start');
        else if (Math.abs(p.turnRate) < 0.5 && p.modeT > 0.4) set('idle');
        break;
    }
    // Step 7c: every loop runs at its owner's own rate from its own start.
    const loopT = p.idleT * p.rate + p.loopOff;
    const idleRow = this.row(idleName, loopT, c);
    if (p.mode === 'idle') {
      if (p.swapT < 0.6 && p.prevName) {
        p.rowA = p.prevName === '#hold' ? p.holdRow : this.row(p.prevName, loopT, c);
        p.rowB = idleRow;
        p.blend = smooth(0, 0.6, p.swapT);
      } else {
        p.rowA = idleRow;
        p.rowB = gaitA;
        p.blend = 0;
      }
    } else if (p.mode === 'start') {
      // Setting off: idle eases into the walk cycle (the step phase is already running at the ground speed).
      p.rowA = idleRow;
      p.rowB = gaitA;
      p.blend = smooth(0, 0.35, p.modeT);
    } else if (p.mode === 'move') {
      if (p.wadeW > 0) {
        p.rowA = wRun > 0.5 ? runRow : walkRow;
        p.rowB = wadeRow;
        p.blend = smooth(0, 1, p.wadeW);
      } else {
        p.rowA = walkRow;
        p.rowB = runRow;
        p.blend = wRun;
      }
    } else if (p.mode === 'stop') {
      // Coming to a halt: the gait eases into idle.
      p.rowA = gaitA;
      p.rowB = idleRow;
      p.blend = smooth(0, F ? 0.24 : 0.4, p.modeT);
    } else {
      p.rowA = idleRow;
      p.rowB = this.row(p.turnSign > 0 ? 'turn-left' : 'turn-right', p.modeT, c);
      p.blend = smooth(0, 0.25, p.modeT) * (1 - smooth(0.2, 0.5, p.modeT - 0.6));
    }
    this.overlay(p, dt);
  }

  // ---------------------------------------------------------------- step 7c: actions, bodies, props, effects

  /** The rules' state into the person: body state, action, sparring, carrying (with pick-up / put-down), wading. */
  private takeRules(p: Person, u: Unit, tick: number, alpha: number): void {
    const S = SPHERE_UNITS;
    if (u.state !== p.ust) {
      if (u.state === FLYING) {
        p.fallT = 0;
        p.killed = u.killed;
        p.from.set(u.from[0] / S, u.from[1] / S, u.from[2] / S).normalize();
        p.land.set(u.land[0] / S, u.land[1] / S, u.land[2] / S).normalize();
        // Thrown the way it faces: falls on its front.
        p.knockFront = p.land.clone().sub(p.from).dot(p.h1) > 0;
        // Step 11a: a fight's knock-down plays the approved roll(s) (no ragdoll); the debug blast keeps the ragdoll.
        // Step 29: a Whirlwind's throw is a ragdoll too: lifted high, tumbling, flung.
        p.wantRag = u.knock === 0 || u.knock === 3;
        p.windFly = u.knock === 3 ? u.flyN / 10 : 0;
        p.wantTumble = 'thrown';
        p.flyS = u.flyN / 10;
        p.ov = null;
        p.gu = null;
      } else if (u.state === DROWNED) {
        p.fallT = 0;
        p.rag = null;
        p.tumble = null;
        p.gu = null;
        const at = p.dir.clone().multiplyScalar(R);
        this.fx.burst('drop', at, 22, null, 1.2);
        this.fx.ripple(at, 0.2, 1.6, 1.4);
        this.fx.ripple(at, 0.1, 0.9, 1.0);
      } else if (p.ust === FLYING && (u.state === DOWN || u.state === DEAD)) {
        // Landed: a puff of dust.
        this.fx.burst('puff', p.feet.clone(), 14, null, 0.9);
      } else if (u.state === DEAD && fallsAgain(p.ust, p.tumble)) {
        // Step 11a: killed where it stood: forward onto its front, or (hit from in front) onto its back.
        // (Step 257: or while it was getting up.)
        p.fallT = 0;
        p.killed = false;
        p.knockFront = !u.deathBack;
        p.wantTumble = 'dies';
        // Step 258: thrown the way the last blow came from (a fireball throws harder than a blade).
        const by = this.people.get(u.hitBy) ?? this.shamans?.fighter(u.hitBy);
        p.blowTo = u.hitT >= 0 && tick - u.hitT < 12 ? drivenBy(by?.dir, p.dir, by && 'role' in by && by.role === ROLE_EMBER ? 1.7 : 1.1) : null;
        p.ov = null;
        p.gu = null;
      } else if (p.ust === ALIVE && u.state === DOWN) {
        // An Earthshake takes the ground from under them.
        p.fallT = 0;
        p.killed = false;
        p.wantTumble = 'shaken';
        p.ov = null;
        p.gu = null;
      }
      p.ust = u.state;
    }
    p.secLeft = Math.max(0, (u.stateT - alpha) * 0.1);
    p.floating = u.floatT > tick;
    // Step 8: the evening routine: dancers dance (the circle dance), those on the log seats sit facing the fire,
    // the night watch warms its hands; someone going in at a Hut door fades out (and back in at dawn).
    const eve = u.activity === ACT_EVENING ? u.eve : 0;
    p.eve = eve;
    // Step 11a: a chant's listeners sit (the evening seat's stance) facing the singer.
    // Step 238 (Elliott): in a canoe they kneel and row (rowing.ts); in a balloon they stand still.
    // Step 53 (Elliott): an Emberthrower fighting from a vessel stands in it, faces its target and throws.
    const vFight = p.ust === ALIVE && !!u.vessel && u.role === ROLE_EMBER && !!(u.foeU || u.foeB) && u.acting && (u.face[0] !== 0 || u.face[1] !== 0 || u.face[2] !== 0);
    const eveSt = p.ust !== ALIVE ? null : u.vessel || u.wayWet ? (vFight || !this.perched.get(p.id)?.row ? null : 'kneel') : u.callT ? 'kneel' : u.walking ? null : u.listen ? 'kneel' : u.wildSit ? 'kneel' : eve === EVE_SEAT || (u.order === ORDER_ACT && u.act === DO_SIT && u.acting) ? 'kneel' : null;
    // The Wanderers sit down at their fire each in their own time, and get up again; one being called kneels.
    const camps = u.wildSit && !u.callT && !u.walking && !u.vessel && !u.listen && p.ust === ALIVE;
    if (camps) p.sitT ??= -2.5 * Math.random();
    else {
      if (p.sitT !== null && p.sitT > 0 && !u.walking && !u.callT && !p.ov && p.ust === ALIVE) p.ov = { name: 'rise', t: 0, as: 'nomad-up' };
      p.sitT = null;
    }
    // Step 207: under a chant: the knees give, they sway, and rise as it wins them.
    p.heed = u.listen && !u.vessel && p.ust === ALIVE && this.isNew(p) ? u.listenT / 10 : -1;
    if (p.heed >= 0) {
      const left = (isWarrior(u) ? COMBAT.convertWarrior : COMBAT.convertKin) / 10 - p.heed;
      // (A warrior stays where it is: its kneel must have faded away before the rise ends.)
      const up = isWarrior(u) ? HEED_UP_WARRIOR : HEED_UP;
      if (p.heed < HEED_SINK) p.ov = p.ov?.as?.startsWith('heed-sink') ? p.ov : { name: 'kneel', t: p.heed, as: `heed-sink${heldBy(u.role)}`, dur: HEED_SINK };
      else if (left <= up && !p.ov?.as?.startsWith('heed-rise')) p.ov = { name: 'rise', t: up - left, as: `heed-rise${heldBy(u.role)}`, dur: 1.9 };
    }
    if (u.converted !== p.converted) {
      if (p.converted !== -2 && u.converted >= 0 && p.ust === ALIVE) for (const h of [0.15, 0.6, 1.05, 1.5]) this.fx.burst('spirit', p.feet.clone().addScaledVector(p.dir, h), 14, null, 0.5);
      p.converted = u.converted;
    }
    if (eveSt !== p.eveStance) {
      // Step 28: one called by Call of Kin rises from its kneel as it joins (then walks to her side).
      if (p.eveStance === 'kneel' && !eveSt && p.ust === ALIVE && u.converted >= 0 && tick - u.converted < 5 && !p.ov?.as?.startsWith('heed-rise')) p.ov = { name: 'rise', t: 0 };
      if (p.eveStance && p.stance === p.eveStance) {
        p.stance = null;
        p.faceTo = null;
      }
      if (eveSt && !p.stance) {
        p.stance = eveSt;
        if (eveSt === 'kneel' && !u.vessel && (u.face[0] || u.face[1] || u.face[2])) p.faceTo = new THREE.Vector3(u.face[0], u.face[1], u.face[2]).normalize().multiplyScalar(R);
      }
      p.eveStance = eveSt;
    }
    if (vFight) {
      p.vesselFace = (p.vesselFace ?? new THREE.Vector3()).set(u.face[0], u.face[1], u.face[2]).normalize().multiplyScalar(R);
      p.faceTo = p.vesselFace;
    } else if (p.vesselFace) {
      if (p.faceTo === p.vesselFace) p.faceTo = null;
      p.vesselFace = null;
    }
    // Step 9a: a Chop order chops like the 7c action (and bucks a fallen trunk with downward blows).
    // Step 9b: builders dig (levelling), hammer, lift and tie (building), and chop a plot's trees, like the 7c actions.
    const act = u.order === ORDER_ACT || u.order === ORDER_CHOP || u.order === ORDER_BUILD || u.order === ORDER_GATHER ? (u.act === DO_SIT ? 0 : u.act) : eve === EVE_DANCE && u.acting ? DO_DANCE : 0;
    p.buck = ((u.order === ORDER_CHOP || u.order === ORDER_BUILD) && u.tree >= 0 && u.act === DO_CHOP && this.treeFallen(u.tree)) ||
      // Step 65: Kin at the Sky Stone strike it with downward hammer blows.
      (u.order === ORDER_ACT && u.act === DO_CHOP && u.actId === SKY_RULES.actId);
    p.logKind = u.log;
    if (u.carrying) p.basket = u.basket > 0;
    p.work = u.work;
    if (act !== p.act) {
      // Leaving prayer: rise (unless walking off at once); starting it: kneel first.
      if (p.act === DO_PRAY && p.ust === ALIVE) p.ov = { name: 'rise', t: 0 };
      p.act = act;
      p.actT = 0;
    }
    if (u.acting && !p.acting && act === DO_PRAY) p.ov = { name: 'kneel', t: 0 };
    p.acting = u.acting;
    p.face.set(u.face[0] / S, u.face[1] / S, u.face[2] / S).normalize();
    // Sparring: a swing starts at its tick; a reaction waits for its own (the blow landing).
    if (u.swing !== p.swingTick) {
      p.swingTick = u.swing;
      // Step 119: warriors standing about don't strike at the air (Elliott: it looked strange); at a training post they do.
      if (u.swing >= 0 && p.ust === ALIVE && !this.idlePractice(u) && !(kneels(p.wor) && !u.foeU && !u.foeB)) {
        // Step 10b: an Emberthrower at a dummy throws a fireball at it; practising, it swipes a flare.
        const t0 = Math.max(0, (tick - u.swing + alpha) * 0.1);
        // Step 11a: real fights: the Emberthrower's twin-fireball push, the Shieldbearer's sword, a shove (Kin and
        // Shieldbearers), fists. The fireballs themselves come from the rules (CombatFx).
        if (u.foeU || u.foeB) {
          // Step 25c: every swing its own pace (round the same contact moment) and fullness, so a crowd never moves
          // in step.
          const rate = 0.88 + 0.24 * seedU((u.swing * 7919 + p.id * 104729) >>> 0, 41);
          const amp = 0.92 + 0.08 * seedU((u.swing * 7919 + p.id * 104729) >>> 0, 42);
          // (Step 207: its weak swipe at one beside it is a blow with a burning hand, not a throw.)
          if (u.role === ROLE_EMBER && u.swingKind === 1) {
            p.ov = { name: 'club-swing-b', t: t0, as: this.blow(p, u.swing, false), dur: CAST_S };
            p.fireWant = 1;
          } else // (Step 207: on the clock people are drawn by, a tick behind the rules: it lands as its hurt shows, not 0.1 s before.)
          p.ov = { name: u.swingKind ? 'club-swing-b' : 'club-swing-a', t: Math.max(0, t0 - 0.1), as: this.blow(p, u.swing, u.swingKind === 2, u.foeU, u.role === ROLE_EMBER), dur: BLOW_S, rate, amp: MELEE(p.drawRole) ? 1 : amp, fight: true };
        } else if (u.role === ROLE_EMBER && isWarrior(u)) this.emberSwing(p, u);
        else p.ov = { name: u.swingKind ? 'club-swing-b' : 'club-swing-a', t: t0, as: this.blow(p, u.swing, false), dur: BLOW_S };
      }
    }
    // Step 25b: hit feedback (the Combat Arena's proposed rules): a jolt through the body away from the blow, dust and a
    // few dark flecks of blood (a small mark where they land); a shield block throws chips off the shield instead.
    if (u.hitT !== p.hitTick) {
      p.hitTick = u.hitT;
      const by = this.people.get(u.hitBy) ?? this.shamans?.fighter(u.hitBy);
      if (u.hitT >= 0 && tick - u.hitT < 4 && by && p.ust === ALIVE) {
        const away = p.dir.clone().sub(by.dir);
        away.addScaledVector(p.dir, -away.dot(p.dir));
        if (away.lengthSq() > 1e-12) {
          away.normalize();
          const chest = p.feet.clone().addScaledVector(p.dir, 1.25);
          if (u.hitKind === 2) {
            this.fx.burst('spark', chest.addScaledVector(away, -0.35), 7, away.clone().negate(), 1.3);
            p.jolt = 0.4;
          } else {
            this.fx.burst('blood', chest.clone().addScaledVector(away, 0.12), 5, away, 1.6);
            this.fx.burst('dust', p.feet.clone().addScaledVector(away, 0.2), 4, away, 0.5);
            p.jolt = 1;
          }
          p.joltDir.copy(away);
        }
      }
    }
    if (u.react !== p.reactTick) {
      p.reactTick = u.react;
      p.reactAt = u.react;
      p.reactKind = u.reactKind;
    }
    if (p.reactAt >= 0 && tick + alpha >= p.reactAt && p.ust === ALIVE) {
      p.ov = { name: p.reactKind === REACT_BLOCK ? 'block' : 'flinch-front', t: (tick + alpha - p.reactAt) * 0.1 };
      p.reactAt = -1;
    }
    // Carrying: picked up or put down while standing plays the clip; the bundle appears or goes half-way through.
    if (u.carrying !== p.carrying) {
      if (p.speed < 0.6 && p.ust === ALIVE && p.id !== -1) p.ov = { name: u.carrying ? 'pick-up' : 'put-down', t: 0 };
      p.carrying = u.carrying;
    }
    const ovC = p.ov && (p.ov.name === 'pick-up' || p.ov.name === 'put-down') ? p.ov : null;
    p.carryVis = ovC ? (ovC.t < 0.55 * this.dur(ovC.name)) !== p.carrying : p.carrying;
    p.wading = u.wading && u.state === ALIVE;
    p.sick = u.sickT > tick && u.state === ALIVE;
    // Trance Song: they sway to its wingbeats as it takes them; let go, they wipe it from their eyes.
    const held = u.tranceT > tick && u.state === ALIVE;
    p.swayed = held ? sway(LAND.trance.ticks / 10 - (u.tranceT - tick - this.alpha) / 10) : 0;
    if (p.tranced && !held && u.state === ALIVE && p.speed < 0.3 && !p.inFight) this.wipe(p);
    p.tranced = held;
  }

  private dur(name: string): number {
    return this.clip[name].frames / this.manifest.fps;
  }

  /**
   * The work and worship loops of a debug action (null when not doing one), and the prop in hand. Building runs a
   * cycle: hammering, a lift, tying a lashing, then a log picked up and set down.
   */
  private actClip(p: Person, dt: number): string | null {
    p.prop = 0;
    if (p.ust !== ALIVE || !p.act) return null;
    p.actT += dt;
    if (p.act === DO_FLEE || !p.acting) return null;
    switch (p.act) {
      case DO_CHOP:
        p.prop = 1;
        if (p.buck && Math.random() < dt / 14) this.wipe(p);
        return p.buck ? 'hammer' : 'chop';
      case DO_LEVEL:
        p.prop = 3;
        return 'dig';
      case DO_PRAY:
        return 'pray';
      // Step 144: picking fruit: both hands busy at the bush (the lashing clip, without its cord).
      case DO_GATHER:
        return 'tie';
      // Step 146: blows with the belt axe.
      case DO_HUNT:
        p.prop = 1;
        return 'hammer';
      case DO_DANCE:
        return ['dance-a', 'dance-b', 'dance-c'][(p.id + p.look.manner) % 3];
      case DO_FIGHT:
        p.prop = 2;
        return 'club-ready';
      case DO_BUILD: {
        const T = 26, t = (p.actT + p.loopOff) % T, prev = (p.actT - dt + p.loopOff) % T;
        const at = (x: number): boolean => prev < x && t >= x;
        if (at(3.6) && Math.random() < 0.6) this.wipe(p);
        if (at(8)) p.ov = { name: 'lift', t: 0 };
        if (at(20)) p.ov = { name: 'pick-up', t: 0, next: 'put-down' };
        const hammering = t < 14;
        if (hammering && !p.ov) p.prop = 1;
        return hammering ? 'hammer' : 'tie';
      }
    }
    return null;
  }

  // ---------------------------------------------------------------- step 7e: warriors and the Wanderer

  /** Step 118: a short pause in the hammering: the brow wiped, a look at the work. */
  private wipe(p: Person): void {
    if (!p.ov && this.isNew(p)) p.ov = { name: 'wave', t: 0, as: 'work-wipe', dur: 3.95 };
  }

  /** The rules' role and disguise into the person; a Shade's disguise dropping (revealed) staggers it. */
  private takeRole(p: Person, u: Unit): void {
    const wasDisguised = p.disguisedAs >= 0;
    const prevDisguise = p.disguisedAs;
    if (u.role !== p.role) {
      p.stance = null;
      p.eveStance = null; // (asked for again on the next tick: a Wanderer first seen at its camp sits)
      p.sneak = false;
      p.fireWant = u.role === ROLE_EMBER ? 1 : 0;
      p.roleEv = null;
    }
    p.role = u.role;
    p.disguisedAs = u.disguisedAs;
    if (u.disguisedAs !== prevDisguise && u.disguisedAs >= 0 && p.ust === ALIVE) this.fx.burst('puff', p.feet.clone().addScaledVector(p.dir, 0.9), 18, null, 0.9);
    if (wasDisguised && u.disguisedAs < 0 && p.ust === ALIVE) {
      p.ov = { name: 'flinch-back', t: 0 };
      this.fx.burst('puff', p.feet.clone().addScaledVector(p.dir, 1.2), 16, null, 0.8);
    }
    // Step 234: a disguised Shade is a Kin of the imitated tribe to everyone, its own side too.
    const look = shadeLook(u);
    p.drawRole = look.role;
    p.drawTribe = (look.tribe + p.tribeShift) % 4;
    if (u.state !== ALIVE) {
      p.stance = null;
      p.fireWant = 0;
    }
  }

  /**
   * The palms (right, left), in the world. Step 10b: the pose is blended once for both hands, and the result kept for
   * the frame (an Emberthrower's fire asks for its palms up to three times a frame; a crowd of them was 1 ms+).
   */
  private palms(p: Person): [THREE.Vector3, THREE.Vector3] {
    const c = this.palmCache.get(p);
    if (c && c.frame === this.frameNo) return c.at;
    if (this.isNew(p) && p.item && this.newView) {
      const it = { ...p.item, feet: p.feet, q: this.leaning(p, this.frameQuat(p), false), drop: p.slope.drop };
      const r = this.newView.palm(it, 'r', new THREE.Vector3()) ?? p.feet.clone().addScaledVector(p.dir, 1.2);
      const l = this.newView.palm(it, 'l', new THREE.Vector3()) ?? r.clone();
      const at: [THREE.Vector3, THREE.Vector3] = [r, l];
      this.palmCache.set(p, { frame: this.frameNo, at });
      return at;
    }
    const B = this.manifest.bodies[p.look.body];
    const { pos, rot } = blendPose(this.anim, p.look.body, p.rowA, p.rowB, p.blend);
    const fq = this.frameQuat(p);
    const out: THREE.Vector3[] = [];
    for (const [k, s] of [[1, 'R'], [0, 'L']] as const) {
      const b = this.skel.B[`wrist.${s}`];
      const w = B.head[b], t = B.handTip[k];
      const o = qrot(rot[b], [(t[0] - w[0]) * 0.55, (t[1] - w[1]) * 0.55, (t[2] - w[2]) * 0.55]);
      out.push(new THREE.Vector3(pos[b][0] + o[0], pos[b][1] + o[1], pos[b][2] + o[2]).multiplyScalar(p.look.stride).applyQuaternion(fq).add(p.feet));
    }
    const at: [THREE.Vector3, THREE.Vector3] = [out[0], out[1]];
    this.palmCache.set(p, { frame: this.frameNo, at });
    return at;
  }
  private readonly palmCache = new WeakMap<Person, { frame: number; at: [THREE.Vector3, THREE.Vector3] }>();

  // ---------------------------------------------------------------- step 10b: trained warriors and practice dummies

  /** Where each dummy stands this frame (world, chest height), by id. */
  readonly dummyAt = new Map<number, THREE.Vector3>();

  /**
   * Step 10b: a warrior's orders into its look: training inside a lodge (faded out), sneaking (the rules' Shade
   * gait), a guard stance at a dummy or the training posts (Shieldbearer), the chant (Truthsinger, drum and rattle),
   * crouched watching (Shade), and sitting by the lodge at night. Played with the 7e clips as they are.
   */
  /** A Kin-dummy's frame: it stands where it was put. */
  private dummyFrame(p: Person, dt: number): void {
    p.seen = this.frameNo;
    p.speed = 0;
    p.turnRate *= Math.max(0, 1 - dt * 6);
  }

  /** Whether a Shieldbearer stands at its lodge's training posts (main knows the lodges). */
  atPost: (u: Unit) => boolean = () => false;
  /** The rules have an idle warrior practise, with nothing in front of it to strike: drawn at rest. */
  private idlePractice(u: Unit): boolean {
    return u.drill === DRILL_PRACTICE && u.order !== ORDER_ATTACK && (u.role === ROLE_EMBER || (u.role === ROLE_SHIELD && !this.atPost(u)));
  }

  private takeWar(p: Person, u: Unit): void {
    p.inside = u.inside;
    p.inFight = u.order === ORDER_ATTACK && (!!u.foeU || !!u.foeB) && u.state === ALIVE;
    if (u.state === ALIVE && !p.gu && !p.tumble) p.blade = p.inFight;
    if (p.inFight || (p.foughtTo > this.lookClock && (u.state !== ALIVE || p.tumble))) p.foughtTo = this.lookClock + FOUGHT_S;
    p.foeId = p.inFight ? u.foeU : 0;
    p.planted = !u.walking;
    if (u.sneak !== p.uSneak) {
      p.uSneak = u.sneak;
      p.sneak = u.sneak;
    }
    let st: string | null = null;
    if (isWarrior(u) && u.state === ALIVE && !u.walking && !u.inside) {
      if (u.drill === DRILL_SIT) st = 'kneel';
      else if (u.chant) st = 'talk-a';
      else if (u.role === ROLE_SHIELD && (u.acting || (u.drill === DRILL_PRACTICE && !this.idlePractice(u)))) st = 'club-ready';
      else if (u.role === ROLE_SHADE && u.drill === DRILL_PRACTICE) st = 'kneel';
      // Step 11a: a Shade lighting a building kneels at it.
      if (u.role === ROLE_SHADE && ((u.fireB && u.errand === ERRAND_FIRE && u.acting) || u.lookout)) st = 'kneel';
    }
    if (st !== p.warSt) {
      if (p.warSt && p.stance === p.warSt) {
        p.stance = null;
        p.faceTo = null;
      }
      if (st && !p.stance) p.stance = st;
      p.warSt = st;
    }
  }

  /** Step 119: the blow drawn for a swing (as the player sees them: a disguised Shade fights like a Kin). */
  private blow(p: Person, swing: number, shove: boolean, foe = 0, close = false): string | undefined {
    // Step 207: still on the ground as it lands (not already getting up).
    const o = foe ? this.people.get(foe) : undefined, she = foe && !o ? this.shamans?.fighter(foe)?.pose : undefined;
    const down = she ? (she === 'lying' || she === 'rising' ? she : '') : o?.ust === DOWN ? (o.secLeft > COMBAT.meleeLand * 0.1 + 0.6 ? 'lying' : 'rising') : '';
    if (!this.isNew(p)) return shove ? 'push' : undefined;
    return (p.blow = lowBlow(blowOf(p.drawRole, p.id, swing, shove, p.blow, down, close), o?.drawRole));
  }

  /** An Emberthrower's strike: a fireball at the dummy it attacks; in practice, a swipe of flame. */
  private emberSwing(p: Person, u: Unit): void {
    const at = u.order === ORDER_ATTACK ? this.dummyAt.get(u.dummy) : undefined;
    if (at && p.feet.distanceTo(at) < 40) {
      p.head.copy(at.clone().sub(p.feet).addScaledVector(p.dir, -at.clone().sub(p.feet).dot(p.dir)).normalize());
      p.ov = { name: 'club-swing-b', t: 0, as: this.blow(p, u.swing, false), dur: CAST_S };
      p.fireWant = 1;
      p.roleEv = { name: 'throw', t: 0, done: false, target: at.clone() };
    } else {
      p.ov = { name: 'club-swing-a', t: 0, as: this.isNew(p) ? 'ember-sweep' : undefined, dur: CAST_S };
      p.roleEv = { name: 'swipe', t: 0, done: false, target: null };
    }
  }

  /**
   * Step 10b: the debug practice dummies. Straw ones are drawn by DummyView; Kin-dummies are drawn here as people
   * (ids below DUMMY_ID0) who stand still, flinch when struck and sit and listen while a chant reaches them.
   */
  setDummies(list: readonly Dummy[], tick: number): void {
    const S = SPHERE_UNITS;
    this.dummyAt.clear();
    const seen = new Set<number>();
    for (const d of list) {
      const dir = new THREE.Vector3(d.p[0] / S, d.p[1] / S, d.p[2] / S).normalize();
      this.dummyAt.set(d.id, dir.clone().multiplyScalar(R + this.ground(dir.x, dir.y, dir.z) + 1.1));
      if (d.kind !== DUMMY_KIN) continue;
      const id = DUMMY_ID0 - d.id;
      seen.add(id);
      let p = this.people.get(id);
      if (!p) {
        const h = new THREE.Vector3(0, 1, 0).cross(dir);
        if (h.lengthSq() < 1e-6) h.set(1, 0, 0);
        h.applyAxisAngle(dir, (d.id * 2.4) % 6.28).normalize();
        p = this.newPerson(id, kinLook(0x9e3779b1 ^ (d.id * 7919)), d.id & 3, dir, h);
        p.dummyHit = d.hit;
        this.people.set(id, p);
      }
      const sit = d.sitUntil > tick;
      if (sit && p.stance !== 'kneel') {
        p.stance = 'kneel';
        p.ov = null;
      } else if (!sit && p.stance === 'kneel') {
        p.stance = null;
        p.ov = { name: 'rise', t: 0 };
      }
      if (d.hit !== p.dummyHit) {
        p.dummyHit = d.hit;
        if (!sit) p.ov = { name: 'flinch-front', t: 0 };
        if (d.hitKind === HIT_FIRE) this.fire.smoulder(p.feet.clone().addScaledVector(p.dir, 1.2));
      }
    }
    for (const id of [...this.people.keys()]) if (id <= DUMMY_ID0 && !seen.has(id)) this.people.delete(id);
  }

  /** Fire and the timed parts of the roles' actions. */
  private roleFx(p: Person, dt: number, cam: THREE.Vector3): void {
    // Step 119: off duty the flames burn low.
    const low = this.isNew(p) && p.ust === ALIVE && !p.ov && !p.inFight && p.guardTo <= this.lookClock && p.speed < 0.3 ? 0.6 : 1;
    // Step 207: knocked down, the fire goes out; back on their feet in a fight it is lit again, and quickly.
    if (p.drawRole === ROLE_EMBER && p.inFight && p.ust === ALIVE && !p.tumble) p.fireWant = 1;
    // Step 207: under a chant it burns down to embers in their hands; they blow it up again once, and as it wins them it flares.
    let want = p.fireWant * low;
    if (p.drawRole === ROLE_EMBER && p.heed >= 0 && this.isNew(p)) {
      const k = (p.heed - HEED_SINK) % 6.4;
      want = p.ov?.as?.startsWith('heed-rise') ? 1.15 : k > 3.5 && k < 4.4 ? 0.95 : Math.max(0.3, 0.8 - p.heed * 0.1);
    }
    p.fire += (want - p.fire) * Math.min(1, dt * (p.inFight || p.heed >= 0 ? 3 : 1.4));
    // Step 207: the fire leaves the hands with the throw (0.5 s in), and grows back in them.
    if (p.ov?.fight === undefined && p.ov && p.ov.t > 0.5 && p.ov.t < 0.72 && p.foeId && /^ember-(hurl|over|sweep)$/.test(p.ov.as ?? '')) p.fire = 0;
    const near = p.feet.distanceTo(cam) < 90 && p.ust === ALIVE;
    const ev = p.roleEv;
    if (ev) ev.t += dt;
    if (p.drawRole === ROLE_EMBER && near) {
      if (p.fire > 0.03 && !this.shades.get(p.id)?.y && (this.stepping.get(p.id)?.there ?? 1) > 0.5 && (!this.isNew(p) || (p.feet.distanceTo(cam) < (p.dir.dot(this.sunDir) < 0 ? 80 : 40) && this.palmLights++ < (p.dir.dot(this.sunDir) < 0 ? 12 : 6)))) {
        const [r, l] = this.palms(p);
        this.fire.palm(r, p.fire, dt);
        this.fire.palm(l, p.fire * 0.8, dt);
      }
      if (ev && ev.name === 'throw' && !ev.done && ev.t > 0.5) {
        ev.done = true;
        const [r] = this.palms(p);
        const to = ev.target ?? p.feet.clone().addScaledVector(p.head, 14);
        this.fire.throw(r, to, Math.min(1.4, 0.45 + r.distanceTo(to) / 22));
        p.fireWant = 0;
        p.fire = 0;
      }
      // Re-ignite after a throw: the hands brought together, the fire grows back.
      if (ev && ev.name === 'throw' && ev.done && ev.t > 1.6) {
        p.roleEv = null;
        this.roleAct(p.id, 'reignite');
      }
      if (ev && ev.name === 'swipe' && ev.t > 0.25 && ev.t < 0.7) this.fire.trail(this.palms(p)[0], dt);
      // Step 207: a close blow drags its fire after it (the left hand's in the scoop, both in the push).
      const cb = p.ov?.t !== undefined && p.ov.t > 0.24 && p.ov.t < 0.62 ? /^ember-(slap|palm|scoop)/.exec(p.ov.as ?? '')?.[1] : undefined;
      if (cb) {
        const [r, l] = this.palms(p);
        if (cb !== 'scoop') this.fire.trail(r, dt);
        if (cb !== 'slap') this.fire.trail(l, dt);
      }
      if (ev && ev.name === 'reignite' && ev.t > 0.6) {
        p.fireWant = 1;
        p.roleEv = null;
      }
    }
    if (p.drawRole === ROLE_SHADE || (p.role === ROLE_SHADE && p.disguisedAs >= 0)) {
      if (ev && ev.name === 'set-fire' && !ev.done && ev.t > 1.1) {
        ev.done = true;
        const at = ev.target ?? p.feet.clone().addScaledVector(p.head, 0.7);
        const d = at.clone().normalize();
        this.fire.blaze(d.multiplyScalar(R + this.ground(d.x, d.y, d.z)), 9, 1);
      }
    }
    if (p.drawRole === ROLE_SINGER && ev && ev.name === 'push' && !ev.done && ev.t > 0.45) {
      ev.done = true;
      this.fx.burst('puff', p.feet.clone().addScaledVector(p.head, 1.2).addScaledVector(p.dir, 1.1), 18, p.head, 2.2);
    }
    if (ev && ev.done && ev.t > 3) p.roleEv = null;
  }

  /** The people round a singer who sit and listen (ids), while the chant lasts. */
  private readonly sitters = new Map<number, number[]>();

  /**
   * Step 7e, debug: a role's action on a unit (id). Shieldbearer: guard (held), thrust, overhead, block, shove.
   * Emberthrower: flame (in the palms, toggled), throw (at target), reignite, swipe. Truthsinger: chant (held; the
   * Kin within 9 m sit and listen), push. Shade: sneak (toggled), club, set-fire. Wanderer: drink, look, startle.
   * Everyone: hurt. Returns false when the action is not this unit's.
   */
  roleAct(id: number, name: string, target: THREE.Vector3 | null = null): boolean {
    const p = this.people.get(id);
    if (!p || p.ust !== ALIVE) return false;
    const once = (clip: string, next?: string): void => {
      p.ov = { name: clip, t: 0, next };
    };
    const ev = (n: string): void => {
      p.roleEv = { name: n, t: 0, done: false, target: target ? target.clone() : null };
    };
    if (name === 'hurt') {
      once('flinch-front');
      return true;
    }
    switch (p.role) {
      case ROLE_SHIELD:
        if (name === 'guard') p.stance = p.stance === 'club-ready' ? null : 'club-ready';
        else if (name === 'thrust') once('club-swing-a');
        else if (name === 'overhead') once('club-swing-b');
        else if (name === 'block') once('block');
        else if (name === 'shove') once('lift');
        else return false;
        return true;
      case ROLE_EMBER:
        if (name === 'flame') p.fireWant = p.fireWant > 0.5 ? 0 : 1;
        else if (name === 'throw') {
          if (target) p.head.copy(target.clone().sub(p.feet).addScaledVector(p.dir, -target.clone().sub(p.feet).dot(p.dir)).normalize());
          once('club-swing-b');
          p.fireWant = 1;
          ev('throw');
        } else if (name === 'reignite') {
          once('tie');
          ev('reignite');
        } else if (name === 'swipe') {
          once('club-swing-a');
          ev('swipe');
        } else return false;
        return true;
      case ROLE_SINGER:
        if (name === 'chant') {
          const on = p.stance !== 'talk-a';
          p.stance = on ? 'talk-a' : null;
          for (const sid of this.sitters.get(p.id) ?? []) {
            const o = this.people.get(sid);
            if (o && o.stance === 'kneel') {
              o.stance = null;
              o.faceTo = null;
              if (o.ust === ALIVE) o.ov = { name: 'rise', t: 0 };
            }
          }
          this.sitters.delete(p.id);
          if (on) {
            const ids: number[] = [];
            for (const o of this.people.values())
              if (o !== p && o.role !== ROLE_SINGER && o.id >= 0 && o.ust === ALIVE && o.feet.distanceTo(p.feet) < 9 && !o.stance) {
                o.stance = 'kneel';
                o.faceTo = p.feet.clone();
                ids.push(o.id);
              }
            this.sitters.set(p.id, ids);
          }
        } else if (name === 'push') {
          once('point');
          ev('push');
        } else return false;
        return true;
      case ROLE_SHADE:
        if (name === 'sneak') p.sneak = !p.sneak;
        else if (name === 'club') once('club-swing-b');
        else if (name === 'set-fire') {
          once('kneel', 'rise');
          ev('set-fire');
        } else return false;
        return true;
      case ROLE_WANDERER:
        if (name === 'drink') once('kneel', 'rise');
        else if (name === 'look') once('turn-left', 'turn-right');
        else if (name === 'startle') once('flinch-front');
        else return false;
        return true;
    }
    return false;
  }

  /**
   * Animation viewer: clear a person's held stance, toggles and one-off action, and restart its clocks. The role's
   * resting fire comes back (an Emberthrower keeps fire in the palms, as in the game). Returns the ids that were
   * sitting round it (chant), now getting up.
   */
  resetPerson(id: number, role: number): number[] {
    const freed = this.sitters.get(id) ?? [];
    for (const sid of freed) {
      const o = this.people.get(sid);
      if (o && o.stance === 'kneel') {
        o.stance = null;
        o.faceTo = null;
        if (o.ust === ALIVE) o.ov = { name: 'rise', t: 0 };
      }
    }
    this.sitters.delete(id);
    const p = this.people.get(id);
    if (p) {
      p.stance = null;
      p.sneak = false;
      p.ov = null;
      p.roleEv = null;
      p.fireWant = role === ROLE_EMBER ? 1 : 0;
      p.idleT = 0;
      p.phase = 0;
    }
    return freed;
  }

  /** Animation viewer: the person's one-off action is over (or there is no such person). */
  actionDone(id: number): boolean {
    const p = this.people.get(id);
    return !p || (p.ov === null && (p.roleEv === null || p.roleEv.t > 2.5));
  }

  /** Animation viewer: turn sneaking on or off (the Shade's sneak walk). */
  setSneak(id: number, on: boolean): void {
    const p = this.people.get(id);
    if (p) p.sneak = on;
  }

  /** Step 7e: who sits round a singer (ids). */
  sittersOf(id: number): number[] {
    return this.sitters.get(id) ?? [];
  }

  /** Step 7e, debug: draw a person in the next tribe's colours. */
  cycleTribe(id: number): void {
    const p = this.people.get(id);
    if (p) p.tribeShift = (p.tribeShift + 1) % 4;
  }

  /** Step 7e: the actions each role has (debug pickers and keys). */
  static readonly ROLE_ACTS: Record<number, string[]> = {
    [ROLE_SHIELD]: ['guard', 'thrust', 'overhead', 'block', 'shove', 'hurt'],
    [ROLE_EMBER]: ['flame', 'throw', 'reignite', 'swipe', 'hurt'],
    [ROLE_SINGER]: ['chant', 'push', 'hurt'],
    [ROLE_SHADE]: ['sneak', 'club', 'set-fire', 'hurt'],
    [ROLE_WANDERER]: ['drink', 'look', 'startle', 'hurt'],
  };

  /** Step 7e: role, disguise and stance of a person (tests and tools). */
  roleInfo(id: number): { role: number; drawRole: number; drawTribe: number; stance: string | null; fire: number; sneak: boolean; ov: string | null; man: boolean } | null {
    const p = this.people.get(id);
    return p ? { role: p.role, drawRole: p.drawRole, drawTribe: p.drawTribe, stance: p.stance, fire: p.fire, sneak: p.sneak, ov: p.ov?.name ?? null, man: p.look.man } : null;
  }

  /** A once-clip over the rest: eased in 0.2 s and out 0.25 s; moving off cancels a gesture. */
  /** When a blow lands (s after its swing began): the rules' tick, a fight's or practice's at a dummy. */
  private landS(p: Person): number {
    return (p.ov?.fight ? COMBAT.meleeLand : WAR.meleeLand) * 0.1;
  }

  /**
   * Step 207: a Kin or a Shieldbearer steps into (or half a step back from) its blow, so that fist or foot meets the other's body as it is
   * drawn just then, whatever the rules' distance between them; and back again after. Drawing only.
   */
  private stepInto(p: Person, dt: number, cam: THREE.Vector3): void {
    const o = p.ov?.back ?? p.ov, S = o?.fight && o.as ? STRIKES[o.as as keyof typeof STRIKES] : undefined;
    let want = 0, k = 0;
    if (S && o && p.ust === ALIVE && this.isNew(p)) {
      const land = this.landS(p), foe = p.foeId ? this.people.get(p.foeId) : undefined;
      if (o.t <= land && foe && !foe.inside && p.feet.distanceToSquared(cam) < 45 * 45) {
        const s = this.scaleOf(p), at = this.boneAt(foe, S.at, this.stepV).sub(p.feet).dot(p.head);
        const front = foe.drawRole === ROLE_SHIELD && !foe.tumble ? SHIELD_FRONT[o.as as keyof typeof SHIELD_FRONT] : undefined;
        const d = at - (S.ground ? 0 : (front ?? S.skin) * this.scaleOf(foe)) - S.reach * s * (p.look.man ? 1 : 0.955);
        p.stepTo = Math.max(-0.5, Math.min(0.75, d));
      } else if (o.t <= land && !foe && p.foeId && this.shamans?.boneOf(p.foeId, 'pelvis', this.stepV) && p.feet.distanceToSquared(cam) < 45 * 45) {
        // A Shaman, half as tall again: whatever they strike with meets her at the hips.
        const d = this.stepV.sub(p.feet).dot(p.head) - (S.ground ? 0 : o.as === 'push' ? 0.36 : SHAMAN_SKIN) - S.reach * this.scaleOf(p) * (p.look.man ? 1 : 0.955);
        p.stepTo = Math.max(-0.5, Math.min(1.3, d));
      } else if (!foe) p.stepTo = 0;
      k = smooth(0.08, land - 0.02, o.t) * (1 - smooth(land + 0.2, 1.1, o.t));
      want = p.stepTo * k;
    } else p.stepTo = 0;
    const most = 3.5 * dt;
    p.stepIn += Math.max(-most, Math.min(most, want - p.stepIn));
    if (p.ust !== ALIVE) p.stepIn = p.room = p.clear = 0;
    const near = p.foeId && p.ust === ALIVE && MELEE(p.drawRole) && this.isNew(p) ? this.people.get(p.foeId) : undefined;
    let by = p.stepIn - p.room * (1 - k) - p.clear;
    const she = !near && p.foeId && p.ust === ALIVE && MELEE(p.drawRole) && this.isNew(p) ? this.shamans?.fighter(p.foeId) : null;
    // (Not from one lying down; from one getting up, yes.)
    if (near && (near.tumble ? near.tumble.riseT > 0.2 : near.ust === ALIVE) && near.feet.distanceToSquared(p.feet) < 6 && p.feet.distanceToSquared(cam) < 45 * 45) {
      const mine = this.boneAt(p, 'head', this.stepV).dot(p.head) + by;
      const gap = Math.min(this.boneAt(near, 'head', this.stepV).dot(p.head), this.boneAt(near, 'spine_04', this.stepV).dot(p.head)) - mine;
      const arm = p.drawRole === ROLE_SHIELD || near.drawRole === ROLE_SHIELD ? 0.92 : p.drawRole === ROLE_SINGER || near.drawRole === ROLE_SINGER ? 0.8 : 0.68; // (a shield between them: further off)
      // (Two Shades both lunge head first, hooded: further apart, and sooner.)
      const two = p.drawRole === ROLE_SHADE && near.drawRole === ROLE_SHADE;
      p.clear = Math.max(0, Math.min(two ? 0.55 : 0.4, p.clear + ((near.drawRole === ROLE_SHIELD ? 0.48 : two ? 0.42 : 0.3) - gap) * Math.min(1, dt * (two ? 16 : 9))));
      // On guard between blows, both of them: back out to arm's length, as the rules let them stand nose to nose.
      if (k < 0.5 && (gap < arm || (k === 0 && !near.ov?.fight && !near.ov?.hurt))) p.room = Math.max(0, Math.min(0.45, p.room + (arm - gap) * Math.min(1, dt * 3.5)));
    } else if (she && she.pose !== 'gone' && she.feet.distanceToSquared(p.feet) < 9 && this.shamans!.boneOf(p.foeId, 'pelvis', this.stepV)) {
      // Out of a Shaman's skirts; and between blows, out where both can be seen.
      const gap = this.stepV.sub(p.feet).dot(p.head) - (this.boneAt(p, 'head', this.stepV).sub(p.feet).dot(p.head) + by) - SHAMAN_SKIN;
      p.clear = Math.max(0, Math.min(0.5, p.clear + (0.16 - gap) * Math.min(1, dt * 9)));
      if (k < 0.5) p.room = Math.max(0, Math.min(0.6, p.room + (0.95 - gap) * Math.min(1, dt * 3.5)));
    } else {
      // (One just struck down is still falling there: not on through them.)
      const back = dt * (near?.tumble && near.tumble.t.t < 0.9 ? 0.15 : 1);
      p.clear = Math.max(0, p.clear - back);
      p.room = Math.max(0, p.room - back);
    }
    by = p.stepIn - p.room * (1 - k) - p.clear;
    if (Math.abs(by) < 1e-3) return;
    p.feet.addScaledVector(p.head, by);
    const l = 1 / p.feet.length();
    if (!this.perched.has(p.id)) p.feet.multiplyScalar(l * (R + this.ground(p.feet.x * l, p.feet.y * l, p.feet.z * l)));
  }
  private readonly stepV = new THREE.Vector3();
  private readonly stepQ = new THREE.Quaternion();

  /** Where a bone of someone is, as last drawn (world). */
  private boneAt(p: Person, bone: string, out: THREE.Vector3): THREE.Vector3 {
    const a = this.newView!.a, sex: Sex = p.look.man ? 'man' : 'woman', S = a.sexes[sex], k = S.rig.at[bone] * 8 + 4, sc = this.scaleOf(p);
    if (p.tumble) return out.set(p.tumble.pose[k], p.tumble.pose[k + 1], p.tumble.pose[k + 2]).multiplyScalar(sc).applyQuaternion(p.tumble.drawnQ).add(p.tumble.drawnFeet);
    const L = p.lastPose, data = a.boneTex.image.data as Float32Array;
    out.set(0, 0, 0);
    const add = (clip: string, t: number, hold: boolean, w: number): void => {
      const [f0, f1, f] = frameAt(S.file.clips[clip], t, hold);
      for (const [r, x] of [[f0, w * (1 - f)], [f1, w * f]] as const) {
        const o = (a.rowBase[sex] + S.start[clip] + r) * S.cols * 8 + k;
        out.x += data[o] * x; out.y += data[o + 1] * x; out.z += data[o + 2] * x;
      }
    };
    if (L) {
      add(L.a, L.at, L.ah, 1 - L.w);
      add(L.b, L.bt, L.bh, L.w);
    } else add('idle', 0, false, 1);
    return out.multiplyScalar(sc).applyQuaternion(this.frameQuat(p, this.stepQ)).add(p.feet);
  }

  /** Step 207: the blows the rules landed lately (main hands them over), and the last tick seen. */
  struck: readonly { at: number; from: number; to: number; shove: boolean }[] = [];
  private struckSeen = -1;

  /** Step 207: a blow has landed on a Kin or a Shieldbearer: dust where it struck, and the body gives to it. */
  private hit(p: Person, by: { dir: THREE.Vector3; blow?: string }, shove: boolean, cam: THREE.Vector3): void {
    if (!this.isNew(p) || !MELEE(p.drawRole) || p.inside || p.feet.distanceToSquared(cam) > 45 * 45) return;
    const away = p.dir.clone().sub(by.dir);
    away.addScaledVector(p.dir, -away.dot(p.dir));
    if (away.lengthSq() < 1e-14) return;
    away.normalize();
    const S = STRIKES[by.blow as keyof typeof STRIKES], at = this.boneAt(p, S?.at ?? 'head', new THREE.Vector3());
    if (S?.at === 'head' && !S.ground) at.addScaledVector(p.dir, 0.06);
    this.fx.burst('grit', at.addScaledVector(away, -0.12), 14, away.clone().negate(), 1.5);
    if (/^ember-(slap|palm|scoop)/.test(by.blow ?? '')) this.fx.burst('cinder', at, 22, away, 1.6);
    if (p.ust === DOWN && p.tumble && p.tumble.riseT <= 0) {
      const f = p.tumble, v = away.clone().multiplyScalar(0.7).addScaledVector(p.dir, 0.9).applyQuaternion(this.stepQ.copy(f.q).invert());
      nudgeTumble(f.t, [v.x, v.y, v.z]);
      this.fx.burst('dust', p.tumble.drawnFeet.clone(), 5, away, 0.6);
      return;
    }
    if (p.ust !== ALIVE || p.tumble || shove) return;
    p.joltDir.copy(away);
    const hurt = hurtBy(by.blow ?? '', p.drawRole), F = this.newView!.a.sexes[p.look.man ? 'man' : 'woman'].file.clips;
    // Half-way through its own blow it carries on, and only the head and the body show it.
    const own = p.ov?.back ?? (p.ov?.fight && !p.ov.hurt ? p.ov : undefined), left = own ? this.landS(p) - own.t : -1;
    if (own && left > -0.05 && left < 0.24) {
      p.jolt = 1.3;
      p.look3.x += /side|cut|high/.test(hurt) ? -0.7 : hurt === 'kin-hurt-sweep' ? 0.4 : 0;
      p.look3.y += hurt === 'kin-hurt-face' ? -0.5 : /down/.test(hurt) ? 0.5 : 0.15;
      return;
    }
    p.jolt = 0.6;
    if (F[hurt]) p.ov = { name: 'flinch-front', t: 0, as: hurt, dur: clipSeconds(F[hurt]), hurt: true, fight: left > 0, back: left > 0 ? own : undefined };
  }

  /** Step 207: and on a Shaman (hers to draw, caller.ts). */
  private hitShaman(id: number, by: { dir: THREE.Vector3; blow?: string }, cam: THREE.Vector3): void {
    const o = this.shamans?.fighter(id), blow = by.blow ?? '';
    if (!o || o.feet.distanceToSquared(cam) > 45 * 45) return;
    const away = o.dir.clone().sub(by.dir);
    away.addScaledVector(o.dir, -away.dot(o.dir));
    if (away.lengthSq() < 1e-14) return;
    away.normalize();
    const at = new THREE.Vector3();
    if (this.shamans!.boneOf(id, 'pelvis', at)) {
      this.fx.burst('grit', at.addScaledVector(away, -0.28), 14, away.clone().negate(), 1.5);
      if (/^ember-(slap|palm|scoop)/.test(blow)) this.fx.burst('cinder', at, 22, away, 1.6);
    }
    this.shamans!.struck(id, blow, away);
  }

  /** Step 207: fireballs and the people they strike (combatFx.ts). */
  readonly fireBody = {
    at: (z: THREE.Vector3, from: THREE.Vector3, tribe: number, out: THREE.Vector3): { id: number; sure: number } => {
      let best = 2.4, id = 0;
      for (const p of this.people.values()) {
        if (p.id <= 0 || p.tribe === tribe || p.ust !== ALIVE || p.inside || p.lift) continue;
        const d = p.feet.distanceTo(z) - 0.9;
        if (d >= best || p.feet.distanceToSquared(z) > 9) continue;
        best = d;
        id = p.id;
        const to = this.stepV.copy(from).sub(p.feet);
        to.addScaledVector(p.dir, -to.dot(p.dir)).normalize();
        const shield = p.drawRole === ROLE_SHIELD && to.dot(p.head) > 0;
        out.copy(p.feet).addScaledVector(p.dir, shield ? 1.12 : 1.15).addScaledVector(to, shield ? 0.55 : 0.22);
      }
      return { id, sure: 1 - smooth(1.5, 2.4, best) };
    },
    coming: (id: number, from: THREE.Vector3): void => {
      const p = this.people.get(id), F = p && this.isNew(p) ? this.newView!.a.sexes[p.look.man ? 'man' : 'woman'].file.clips['shield-fire'] : null;
      if (!p || !F || p.drawRole !== ROLE_SHIELD || p.ust !== ALIVE || p.tumble || (p.braceT > 0.1 && p.braceT < 0.5) || this.stepV.copy(from).sub(p.feet).dot(p.head) <= 0) return;
      if (p.ov?.fight && !p.ov.hurt) return; // (Its own blow goes on.)
      p.braceT = 0;
      p.braceAt.copy(p.feet).normalize();
      p.ov = { name: 'flinch-front', t: 0, as: 'shield-fire', dur: clipSeconds(F), hurt: true };
    },
    hit: (id: number, from: THREE.Vector3): void => {
      const p = this.people.get(id);
      if (!p) return;
      const away = p.feet.clone().sub(from);
      away.addScaledVector(p.dir, -away.dot(p.dir)).normalize();
      p.joltDir.copy(away);
      p.jolt = 1.3;
    },
  };

  private overlay(p: Person, dt: number): void {
    const o = p.ov;
    if (!o) return;
    // Step 25c: a fight's swing carries on through a small step (it is cut only by a real walk or run).
    const fightSwing = p.inFight && (!!o.as || o.name.startsWith('club'));
    // Step 207: nor by the last of the run-in, or before it has landed: every blow that does damage is seen.
    const held = o.as === 'shield-fire' || !!o.fight && (p.planted || o.t < this.landS(p) + 0.12);
    if ((p.mode === 'move' || p.mode === 'start') && !(fightSwing && p.speed < 1.0) && !held) {
      p.ov = null;
      return;
    }
    o.t += dt;
    if (o.back) {
      o.back.t += dt;
      if (o.back.t >= this.landS(p) - 0.17) {
        p.ov = o.back;
        this.overlay(p, 0);
        return;
      }
    }
    // A faster or slower swing ends sooner or later after its contact.
    const land = this.landS(p);
    const d0 = o.dur ?? this.dur(o.name);
    const d = o.rate ? land + Math.max(0.2, d0 - land) / o.rate : d0;
    if (o.t >= d) {
      p.ov = o.next ? { name: o.next, t: 0 } : null;
      return;
    }
    const w = smooth(0, o.hurt ? 0.05 : fightSwing ? 0.12 : 0.2, o.t) * (1 - smooth(d - 0.25, d, o.t)) * (o.amp ?? 1);
    const base = p.blend < 0.5 ? p.rowA : p.rowB;
    p.rowA = base;
    p.rowB = this.row(o.name, o.t, false);
    p.blend = w;
    // (Step 7e: not for the spear, the fire or the rattle in hand.)
    if (o.name.startsWith('club') && (p.drawRole === 0 || p.drawRole >= 4)) p.prop = 2;
  }

  /** Whirlpools (Sea's Hunger: hungerWorld.ts), this frame: who drowns in one is swept round and in before they go under. */
  pools: readonly { at: THREE.Vector3; up: THREE.Vector3; r: number; t: number }[] = [];
  private sweep(p: Person): void {
    for (const P of this.pools) {
      const off = this.swept.copy(p.feet).sub(P.at), high = off.dot(P.up);
      off.addScaledVector(P.up, -high);
      const d = off.length();
      if (d > P.r * 1.05 || d < 0.05) continue;
      const k = Math.min(1.5, p.fallT), turn = (-2.6 * k * k) / (0.5 + d / P.r);
      off.applyAxisAngle(P.up, -turn * 0.6).multiplyScalar(1 - 0.22 * k);
      p.feet.copy(P.at).addScaledVector(P.up, high).add(off);
      return;
    }
  }
  private readonly swept = new THREE.Vector3();

  /**
   * Thrown, down, dead and drowned: the falling clip (held on the ground), getting up as the rules stand it up,
   * dying and fading, drowning and sinking. False when standing (and done getting up).
   */
  private bodyRows(p: Person, dt: number): boolean {
    p.lift = 0;
    p.sink = 0;
    p.fadeMul = 1;
    // Step 207: up and already striking: the blow, not the rest of the getting up.
    if (p.ust === ALIVE && p.ov?.fight && p.gu && this.isNew(p)) {
      p.gu = null;
      p.rag = null;
      p.mode = 'idle';
    }
    if (p.ust === ALIVE && !p.gu) return false;
    p.fallT += dt;
    p.prop = 0;
    p.ov = null;
    if (p.ust === DROWNED) {
      // Thrashing, then under (the rules remove it after 1.5 s; no body is left).
      p.rowA = p.rowB = this.row('drown', p.fallT, false);
      p.blend = 0;
      p.sink = 1.8 * smooth(0.3, 1.5, p.fallT);
      p.fadeMul = 1 - smooth(1.0, 1.45, p.fallT);
      return true;
    }
    const fall = p.killed ? (p.knockFront ? 'die-b' : 'die-a') : p.knockFront ? 'knock-front' : 'knock-back';
    const lying = this.row(fall, p.fallT, false);
    if (p.ust === FLYING && !p.rag && !p.tumble) {
      const T = p.windFly || 0.8;
      const k = Math.min(1, p.fallT / T);
      p.lift = (p.windFly ? 4.9 * T * T : 3.2) * k * (1 - k);
    }
    if (p.ust === DEAD && !this.held.has(p.id)) p.fadeMul = remains(deadS(p.secLeft)).fade; // (step 258)
    // Getting up: timed to end as the rules stand the unit up.
    const gName = (p.rag ? faceDown(p.rag) : p.knockFront) ? 'get-up-front' : 'get-up-back';
    if (p.ust === DOWN && !p.gu && p.secLeft <= this.dur(gName)) p.gu = { name: gName, t: this.dur(gName) - p.secLeft, yaw: 0, off: [0, 0, 0], set: false };
    if (p.gu) {
      p.gu.t += dt;
      const d = this.dur(p.gu.name);
      if (p.ust === ALIVE && p.gu.t >= d) {
        // Done: hand over to standing (held last frame, faded by the idle swap).
        p.holdRow = this.row(p.gu.name, d, false);
        p.prevName = '#hold';
        p.swapT = 0;
        p.mode = 'idle';
        p.gu = null;
        p.rag = null;
        return false;
      }
      p.rowA = lying;
      p.rowB = this.row(p.gu.name, p.gu.t, false);
      p.blend = smooth(0, 0.5, p.gu.t);
      return true;
    }
    p.rowA = p.rowB = lying;
    p.blend = 0;
    return true;
  }

  /** Chopping: turned and placed so the axe's stroke lands on the bark (eased in as the work starts). */
  private chopStance(p: Person, dt: number): void {
    const on = p.ust === ALIVE && p.act === DO_CHOP && p.acting && !p.buck && !!this.chopPl[p.look.body];
    p.chopW = Math.max(0, Math.min(1, p.chopW + (on ? dt : -dt) / 0.5));
    if (p.chopW <= 0) return;
    const pl = this.chopPl[p.look.body];
    const w = smooth(0, 1, p.chopW);
    const up = p.dir;
    const t = p.face;
    // Towards the trunk on the ground plane, and where the feet must be: pl.dist from its axis.
    const toT = t.clone().sub(up.clone().multiplyScalar(t.dot(up))).normalize();
    const angle = up.angleTo(t);
    const want = pl.dist / R;
    const dirNew = up.clone().applyAxisAngle(new THREE.Vector3().crossVectors(up, toT).normalize(), angle - want);
    p.dir.lerp(dirNew, w).normalize();
    // Facing: the impact direction (forward turned by yaw) points at the trunk.
    const head = toT.clone().applyAxisAngle(p.dir, pl.yaw);
    head.sub(p.dir.clone().multiplyScalar(head.dot(p.dir))).normalize();
    p.head.lerp(head, w).sub(p.dir.clone().multiplyScalar(p.head.dot(p.dir))).normalize();
    p.groundM = this.ground(p.dir.x, p.dir.y, p.dir.z);
  }

  /** Ragdolls: started when thrown (up to MAX_RAGDOLLS, nearest first come), stepped at 60 Hz until they lie still. */
  private ragdoll(p: Person, dt: number, cam: THREE.Vector3): void {
    if (this.isNew(p)) {
      p.wantRag = false;
      p.rag = null;
      this.fall(p, dt, cam);
      return;
    }
    if (p.wantRag) {
      p.wantRag = false;
      let n = 0;
      for (const o of this.people.values()) if (o.rag) n++;
      if (n < KinView.MAX_RAGDOLLS && p.feet.distanceTo(cam) < 70) {
        const { pos } = blendPose(this.anim, p.look.body, p.rowA, p.rowB, p.blend);
        p.ragQ.copy(this.frameQuat(p));
        p.ragFeet.copy(p.feet);
        p.whirl.set(0, 0, 0);
        const qi = p.ragQ.clone().invert();
        // The throw's speed (it lands in 0.8 s), up to make the arc, and a tumble the way it is thrown.
        const T = p.windFly || 0.8;
        const vel = p.land.clone().sub(p.from).multiplyScalar(R / T).applyQuaternion(qi);
        vel.y = 0;
        const dir = vel.clone().normalize();
        // A Whirlwind's throw goes up high (lands in its flight time) and tumbles hard.
        p.rag = startRagdoll(this.skel, this.anim.heads[p.look.body], pos, [vel.x, p.windFly ? 4.9 * T : 3.9, vel.z], p.windFly ? 7 : 2.5, [dir.x, dir.y, dir.z]);
        p.ragAcc = 0;
      }
    }
    const r = p.rag;
    if (!r) return;
    this.ragdolls++;
    if (p.windFly) {
      // Round with the storm on the way, and back on the throw's own way by the landing.
      p.ragFeet.sub(p.whirl);
      const f = p.ust === FLYING ? Math.min(1, p.fallT / p.windFly) : 1, r = 2.6 * Math.sin(Math.PI * f) ** 1.5, a = p.id * 2.4 - f * 9;
      p.whirl.set(Math.cos(a) * r, 0, Math.sin(a) * r).applyQuaternion(p.ragQ);
      p.ragFeet.add(p.whirl);
    }
    if (p.ust !== FLYING && r.still > 1.5) return;
    const qi = p.ragQ.clone().invert();
    const tmp = new THREE.Vector3();
    const ground = (x: number, z: number): number => {
      tmp.set(x, 0, z).applyQuaternion(p.ragQ).add(p.ragFeet).normalize();
      const h = this.ground(tmp.x, tmp.y, tmp.z);
      return tmp.multiplyScalar(R + h).sub(p.ragFeet).applyQuaternion(qi).y;
    };
    const tl = p.feet.clone().sub(p.ragFeet).applyQuaternion(qi);
    const target: V3 = [tl.x, 0, tl.z];
    p.ragAcc = Math.min(p.ragAcc + dt, 4 / 60);
    while (p.ragAcc >= 1 / 60) {
      p.ragAcc -= 1 / 60;
      stepRagdoll(r, 1 / 60, ground, target, p.ust === FLYING ? 0.02 : 0.08);
    }
  }

  /** Those a Whirlwind has in the air, and where each one's chest is (their dust: windWorld.ts). */
  blown(): { id: number; at: THREE.Vector3 }[] {
    const out: { id: number; at: THREE.Vector3 }[] = [];
    for (const p of this.people.values()) if (p.ust === FLYING && p.windFly && p.rag) { const b = p.rag.x[0]; out.push({ id: p.id, at: new THREE.Vector3(b[0], b[1], b[2]).applyQuaternion(p.ragQ).add(p.ragFeet) }); }
    return out;
  }

  /** Step 188: ragdolls moving at once before they take turns (each is then worked out every 2nd or 3rd frame). */
  static readonly EVERY_FRAME = 32;
  /** Beyond this (m) a falling body feels one slope, not the ground under every joint. */
  private static readonly FINE_GROUND_M = 18;
  /** Ragdolls falling or getting up, this frame and last. */
  private moving = 0;
  private movingWas = 0;

  /**
   * Step 150, all of them since step 188: thrown, killed or shaken off their feet, the new people fall as ragdolls
   * from the pose they are in (fall.ts); the knocked-over get up where they came to rest as the rules stand them up.
   */
  private fall(p: Person, dt: number, cam: THREE.Vector3): void {
    const a = this.newView!.a, sex: Sex = p.look.man ? 'man' : 'woman', sc = this.scaleOf(p);
    // On a tower or aboard, the floor is flat under them.
    const floor = this.perched.get(p.id);
    const ground = floor ? () => floor.groundM : this.ground;
    if (p.wantTumble) {
      const why = p.wantTumble, L = p.lastPose, high = why === 'thrown' && L ? p.drawnM - p.groundM : 0;
      p.wantTumble = null;
      // Knocked off a tower or out of a balloon: from up there.
      const feet = this.fallV.copy(p.dir).multiplyScalar(R + p.groundM + (high > 1 ? high : 0)).addScaledVector(p.head, p.stepIn - p.room - p.clear);
      p.stepIn = p.room = p.clear = 0;
      p.tumble = startFall(a, sex, {
        why, pose: p.tumble?.pose ?? poseOf(a, sex, L), q: this.frameQuat(p), feet, scale: sc, land: p.land, flyS: p.flyS, wind: p.windFly > 0,
        front: p.knockFront, blow: p.blowTo, speed: p.speed, high: high > 1 ? high : 0, robe: p.drawRole === ROLE_SINGER, rnd: (k) => seedU((p.id * 2654435761 + this.frameNo * 40503) >>> 0, k) * 2 - 1,
      });
      // Seen for the first time already on the ground: they lie there.
      if (!L && why !== 'thrown') for (let k = 0; k < 40; k++) stepFall(p.tumble, 0.083, DEAD, 9, 0, p.feet, sc, ground, false);
      p.tumbleCut = true;
    }
    const f = p.tumble;
    if (!f) return;
    this.ragdolls++;
    if (f.t.still < 0.5 || f.riseT > 0) this.moving++;
    const turns = Math.min(3, Math.ceil(this.movingWas / KinView.EVERY_FRAME));
    const wait = turns > 1 && (this.frameNo + p.id) % turns !== 0;
    if (!stepFall(f, dt, p.ust, p.secLeft, p.speed, p.feet, sc, ground, p.feet.distanceTo(cam) < KinView.FINE_GROUND_M, wait) || (p.ust === ALIVE && (p.ov?.fight || /^ember-(hurl|over|sweep)$/.test(p.ov?.as ?? '')))) {
      p.tumble = null;
      p.gu = null;
      p.tumbleCut = true;
    }
  }
  private readonly fallV = new THREE.Vector3();

  /** Effects: tool strokes (posed people only: the tool's real tip), footfall dust and splashes, wading ripples. */
  private effects(p: Person, dt: number, cam: THREE.Vector3): void {
    const d = p.feet.distanceTo(cam);
    if (d > 45 || p.id === -1) return;
    // Footfalls (phase 0 and 0.5 are the two feet down, near enough).
    if (p.ust === ALIVE && p.speed > 0.4 && (p.mode === 'move' || p.mode === 'start')) {
      const ph = p.phase;
      const crossed = (x: number): boolean => (p.stepPh < x && ph >= x) || (x === 0 && ph < p.stepPh);
      for (const x of [0, 0.5])
        if (crossed(x)) {
          const side = new THREE.Vector3().crossVectors(p.dir, p.head).multiplyScalar(x ? -0.11 : 0.11);
          const foot = p.feet.clone().add(side);
          if (d < 30) this.heard?.(p.wading ? 'wade' : 'step', p.feet, p.id);
          if (p.wading) {
            this.fx.burst('drop', p.dir.clone().multiplyScalar(R).add(side), 4, p.head, 0.6);
            this.fx.ripple(foot, 0.1, 0.7, 1.1);
          } else if (p.groundM > 0.2 && (p.speed > 2 || d < 18)) this.fx.burst('dust', foot, p.speed > 2 ? 3 : 1, p.head, 0.4);
        }
      p.stepPh = ph;
    }
    // Standing in water: a slow ring round the legs.
    if (p.wading && p.speed < 0.4) {
      p.rippleT += dt;
      if (p.rippleT > 1.3) {
        p.rippleT = 0;
        this.fx.ripple(p.feet, 0.18, 0.75, 2);
      }
    }
    if (p.ust === DROWNED && Math.random() < dt * 18) this.fx.burst('bubble', p.dir.clone().multiplyScalar(R - 0.3 - Math.random() * 0.5), 1, null, 0.2);
  }

  /** Called from pose(): a work loop's strokes, at the tool's tip. */
  private strokeFx(p: Person, rot: readonly Q4[], pos: readonly V3[], q: THREE.Quaternion): void {
    const name = p.ov || p.mode !== 'idle' || !p.acting ? '' : p.act === DO_CHOP ? (p.buck ? 'hammer' : 'chop') : p.act === DO_LEVEL ? 'dig' : p.act === DO_BUILD && p.prop === 1 ? 'hammer' : '';
    if (!name) {
      p.evName = '';
      return;
    }
    const c = this.clip[name];
    const f = (((p.idleT * p.rate + p.loopOff) * this.manifest.fps) % c.frames + c.frames) % c.frames;
    const hits = this.strokes.get(name + '/' + p.look.body) ?? [];
    if (p.evName === name)
      for (const h of hits)
        if ((p.evF <= h && f > h) || (f < p.evF && (h >= p.evF || f > h))) {
          const tips = (this.manifest.bodies[p.look.body] as unknown as { tips: Record<string, number[]> }).tips;
          const tip = propTip(rot, pos, this.anim.heads[p.look.body], this.skel.B['wrist.R'], name === 'dig' ? tips.stick : tips.axe);
          const w = new THREE.Vector3(tip[0], tip[1], tip[2]).applyQuaternion(q).add(p.feet);
          if (name === 'chop' || p.buck) {
            // Chips fly back off the cut, towards the chopper.
            this.fx.burst('chip', w, 7, p.head.clone().negate(), 1.6);
          } else this.fx.burst(name === 'dig' ? 'dirt' : 'dust', w, name === 'dig' ? 6 : 4, p.dir, 0.5);
        }
    p.evName = name;
    p.evF = f;
  }

  /** Samples a bone (turn, shift) of a body at a row with its fraction, like the shader. */
  /**
   * Close range: the pose on the CPU with the code layers, written to the pose texture row.
   *  - lean into turns (the whole body rolls about the feet);
   *  - foot IK on the drawn ground: each foot to the ground height under it (two-bone: thigh and shin), the pelvis
   *    lowered when one foot has to reach down a slope; feet tilted to the slope while planted;
   *  - head look-at: a glance towards the nearest person within 5 m (limited, eased);
   *  - springs: sash ends, the tunic hem and hair tips lag behind the body's acceleration.
   */
  private pose(p: Person, row: number, ik: boolean, others: readonly Person[]): void {
    const TAU = Math.PI * 2;
    const m = this.manifest;
    const body = m.bodies[p.look.body];
    // Step 7c: blended turns, joints placed at rest length (kinPose.ts): no stretching arms in cross-fades.
    let { rot, pos } = (this.legacyBlend ? legacyBlendPose : blendPose)(this.anim, p.look.body, p.rowA, p.rowB, p.blend);
    // Step 7c: a ragdoll, in today's frame; getting up blends it into the get-up clip, lined up with how it lies.
    if (p.rag) {
      const H = this.anim.heads[p.look.body];
      const rp = ragdollPose(p.rag, this.skel, H);
      const qn = this.frameQuat(p).invert();
      const qd = qn.clone().multiply(p.ragQ);
      const off = p.ragFeet.clone().sub(p.feet).applyQuaternion(qn);
      const D: Q4 = [qd.x, qd.y, qd.z, qd.w];
      const ragP = { rot: rp.rot.map((r) => qmul(D, r)), pos: rp.pos.map((x) => { const y = qrot(D, x); return [y[0] + off.x, y[1] + off.y, y[2] + off.z] as V3; }) };
      if (p.gu) {
        const gr = this.row(p.gu.name, p.gu.t, false);
        const clipP = blendPose(this.anim, p.look.body, gr, gr, 0);
        if (!p.gu.set) {
          const r0 = this.row(p.gu.name, 0, false);
          const c0 = blendPose(this.anim, p.look.body, r0, r0, 0);
          const yawOf = (P: V3[]): number => Math.atan2(P[this.skel.B.neck01][0] - P[0][0], P[this.skel.B.neck01][2] - P[0][2]);
          p.gu.yaw = yawOf(ragP.pos) - yawOf(c0.pos);
          const turned = movePose(c0, p.gu.yaw, [0, 0, 0]);
          p.gu.off = [ragP.pos[0][0] - turned.pos[0][0], 0, ragP.pos[0][2] - turned.pos[0][2]];
          p.gu.set = true;
        }
        const s = 1 - smooth(0.4, this.dur(p.gu.name), p.gu.t);
        const lined = movePose(clipP, p.gu.yaw * s, [p.gu.off[0] * s, 0, p.gu.off[2] * s]);
        ({ rot, pos } = mixPoses(ragP, lined, smooth(0, 0.6, p.gu.t), this.skel, H));
      } else ({ rot, pos } = ragP);
    }
    // Step 7c: the code layers live in kinPose.ts (shared with the tests); here only their inputs.
    const sk = this.skel;
    const B = sk.B;
    if (ik && p.ust === ALIVE && !p.gu) {
      const q = this.frameQuat(p);
      const toWorld = (v: readonly number[]): THREE.Vector3 => new THREE.Vector3(v[0], v[1], v[2]).applyQuaternion(q).add(p.feet);
      const leanT = Math.max(-0.14, Math.min(0.14, -p.turnRate * p.speed * 0.035));
      p.lean += (leanT - p.lean) * 0.15;
      let laugh: Layers['laugh'] = null;
      if (p.laughT >= 0) {
        const env = Math.sin((Math.PI * p.laughT) / 1.4);
        laugh = { env, bob: env * (0.5 + 0.5 * Math.sin(p.laughT * TAU * 4.5)) };
      }
      applyLayers(rot, pos, sk, body.head, {
        stoop: p.look.stoop,
        swing: p.look.swing,
        gaitW: p.mode === 'idle' || p.mode === 'turn' ? 0 : smooth(0.3, 1, p.speed),
        sway: p.group && p.mode === 'idle' && !p.speaking ? 0.018 * Math.sin((p.idleT / 7.5) * TAU + p.look.idlePhase * TAU) : 0,
        laugh,
        lean: p.lean,
        ground: (v) => {
          const w = toWorld(v).normalize();
          return this.ground(w.x, w.y, w.z) - p.groundM;
        },
      });
      // Look-at: in a talk, a listener looks at the speaker and the speaker from one listener to the next; otherwise
      // a glance at the nearest person within 5 m, else ahead.
      let target: THREE.Vector3 | null = null;
      if (p.group && p.mode === 'idle') {
        if (!p.speaking) target = this.people.get(p.listenTo)?.feet ?? null;
        else {
          const mates = others.filter((o) => o !== p && o.group === p.group);
          if (p.lookT <= 0 && mates.length) {
            p.lookAt = mates[(mates.findIndex((o) => o.id === p.lookAt) + 1) % mates.length].id;
            p.lookT = 1.5 + Math.random() * 2.5;
          }
          target = mates.find((o) => o.id === p.lookAt)?.feet ?? null;
        }
      }
      let best = 25;
      if (!target)
        for (const o of others) {
          if (o === p) continue;
          const dd = o.feet.distanceToSquared(p.feet);
          if (dd < best && dd > 0.04) {
            best = dd;
            target = o.feet;
          }
        }
      const qi = q.clone().invert();
      let want = new THREE.Vector3(0, 0, 1);
      if (target) {
        const loc = target.clone().sub(p.feet).applyQuaternion(qi);
        loc.y += 1.5 - pos[B.head][1];
        want = loc.normalize();
      }
      const yaw = Math.max(-0.9, Math.min(0.9, Math.atan2(want.x, want.z)));
      const pitch = Math.max(-0.35, Math.min(0.3, Math.asin(Math.max(-1, Math.min(1, want.y)))));
      p.gaze.x += (yaw - p.gaze.x) * 0.06;
      p.gaze.y += (pitch - p.gaze.y) * 0.06;
      // A nod: the head dips and comes back (0.6 s).
      const nod = p.nodT >= 0 ? Math.sin((Math.PI * p.nodT) / 0.6) * (p.speaking ? 0.08 : 0.14) : 0;
      applyLook(rot, pos, sk, p.gaze.x, p.gaze.y, nod);
      this.strokeFx(p, rot, pos, q);
    }
    // Springs: driven by the change of speed and turning, damped.
    const k = 60, c = 9, dt = 1 / 60;
    const acc = new THREE.Vector3(-p.turnRate * p.speed * 0.6, 0, 0);
    const force = acc.clone().multiplyScalar(-0.02).addScaledVector(p.spring, -k).addScaledVector(p.springV, -c);
    force.z += -p.speed * 0.6;
    p.springV.addScaledVector(force, dt);
    p.spring.addScaledVector(p.springV, dt);
    p.spring.clampLength(0, 0.12);
    // Write: per bone the turn and the shift (v' = q v + t, t = head now - q head at rest).
    const o0 = row * TEX_W * 4;
    for (let b = 0; b < BONES; b++) {
      const q = rot[b];
      const h = qrot(q, body.head[b]);
      const o = o0 + b * 8;
      this.poseData[o] = q[0]; this.poseData[o + 1] = q[1]; this.poseData[o + 2] = q[2]; this.poseData[o + 3] = q[3];
      this.poseData[o + 4] = pos[b][0] - h[0]; this.poseData[o + 5] = pos[b][1] - h[1]; this.poseData[o + 6] = pos[b][2] - h[2]; this.poseData[o + 7] = 0;
    }
  }

  /** Step 7c: this person's pose slot for the compute pass (one per person per frame); the row in the fallback. */
  private slot(p: Person): number {
    if (!this.gpu) return p.rowA;
    let k = this.slotOf.get(p);
    if (k === undefined) {
      k = this.jobN++;
      this.slotOf.set(p, k);
      (this.gpu.jobs.array as Float32Array).set([p.rowA, p.rowB, p.blend, p.look.body], k * 4);
    }
    return k;
  }

  /**
   * Step 7c, tools: read the compute pass's poses back and check them: the worst bone length (ratio to rest) and the
   * largest joint difference (m) from the CPU's blendPose for the same jobs.
   */
  async poseCheck(renderer: THREE.WebGPURenderer): Promise<{ jobs: number; worstRatio: number; maxDiffM: number } | null> {
    if (!this.gpu || !this.jobN) return null;
    const n = this.jobN;
    const jobs = (this.gpu.jobs.array as Float32Array).slice(0, n * 4);
    const out = new Float32Array(await renderer.getArrayBufferAsync(this.gpu.read.value));
    let worst = 1, diff = 0;
    for (let k = 0; k < n; k++) {
      const body = Math.round(jobs[k * 4 + 3]);
      const H = this.anim.heads[body];
      const pos: V3[] = [];
      for (let b = 0; b < BONES; b++) {
        const o = (k * TEX_W + b * 2) * 4;
        const h = qrot([out[o], out[o + 1], out[o + 2], out[o + 3]], H[b]);
        pos.push([h[0] + out[o + 4], h[1] + out[o + 5], h[2] + out[o + 6]]);
      }
      for (const r of linkRatios(H, this.anim.parents, pos)) if (Math.abs(r - 1) > Math.abs(worst - 1)) worst = r;
      const cpu = blendPose(this.anim, body, jobs[k * 4], jobs[k * 4 + 1], jobs[k * 4 + 2]);
      for (let b = 0; b < BONES; b++) diff = Math.max(diff, Math.hypot(cpu.pos[b][0] - pos[b][0], cpu.pos[b][1] - pos[b][1], cpu.pos[b][2] - pos[b][2]));
    }
    return { jobs: n, worstRatio: worst, maxDiffM: diff };
  }

  /** Step 7c: build this frame's crowd poses (call after update, before rendering). */
  computePoses(renderer: THREE.WebGPURenderer): void {
    if (this.gpu && this.jobN) renderer.compute(this.gpu.node);
    this.newView?.compute(renderer);
  }

  // ---------------------------------------------------------------- step 13a: the new people

  /** The new people (MetaHuman Kin and the first three warriors); null draws everyone the old way. */
  newView: PeopleView | null = null;
  /** CPU this frame: the new people's poses and batches, their props (ms); of the first, the ragdolls' poses. */
  newMs = { crowd: 0, props: 0, falls: 0 };
  private nearEdge = NEAR_M;
  /** Step 37: most full-detail people at once (NEAR_MAX; fewer on the Lowest graphics preset). */
  nearMax = NEAR_MAX;
  /** Step 37: most people at the close level (MAX_CLOSE; fewer on the Lowest graphics preset). */
  closeMax = MAX_CLOSE;
  /** Step 77 (Lowest preset): far figures animate every 4th frame. */
  thinFar = false;
  /** Step 77: false when the sun casts no shadows (the people's shadow copies are then not written). */
  shadowsOn = true;
  /** Step 77: beyond this (m) people are far figures (KIN_LOD_DIST[2]; 80 m on the Lowest preset). */
  crowdFar: number = KIN_LOD_DIST[2];
  private alpha = 0;
  private lastDt = 1 / 60;
  private palmLights = 0;
  /** Step 13b: lights already taken this frame (the Spiritcallers' stones get theirs first); the limit is 6. */
  reservedLights = 0;
  /** Step 13b: more people for the new view this frame (the Spiritcallers), after the Kin and before the batches close. */
  morePeople: ((v: PeopleView) => void) | null = null;
  private oldRows: { start: number; frames: number; name: string; loop: boolean }[] = [];

  setPeople(v: PeopleView): void {
    this.newView = v;
    this.oldRows = [...this.manifest.clips].sort((a, b) => a.start - b.start).map((c) => ({ start: c.start, frames: c.frames, name: c.name, loop: c.loop }));
    // Chopping: stand where the new chop's horizontal swing meets the trunk.
    this.manifest.bodies.forEach((b, i) => { this.chopPl[i] = v.a.sexes[b.man ? 'man' : 'woman'].chop; });
  }

  /** Drawn as one of the new people: Kin, Shieldbearer, Emberthrower, Truthsinger (not the viewer's test person). */
  private isNew(p: Person): boolean {
    return this.newView !== null && (p.id !== -1 || (this.viewer !== null && this.viewer.lod < 0)) && PEOPLE_ROLES.includes(p.drawRole);
  }

  /** What someone looks like from far (Spirit Step's reflections): a man or not, their size and the way they face. */
  figureOf(id: number): { man: boolean; size: number; fwd: THREE.Vector3 } | null {
    const p = this.people.get(id);
    return p ? { man: p.look.man, size: this.scaleOf(p), fwd: p.head } : null;
  }

  /** Each person's own height: +-4 % (seeded by unit id). */
  private scaleOf(p: Person): number {
    return 0.96 + 0.08 * seedU(p.id * 2654435761, 31);
  }

  /** The old clip a row belongs to and the time in it (s). */
  private oldAt(row: number): { name: string; t: number; loop: boolean } {
    const L = this.oldRows;
    let lo = 0, hi = L.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (L[mid].start <= row) lo = mid;
      else hi = mid - 1;
    }
    const c = L[lo];
    return { name: c.name, t: (row - c.start) / this.manifest.fps, loop: c.loop };
  }

  /** Step 25c: a fight clip's contact time (s), per clip file. */
  /** Step 198: nearer the camera than this the figures sound their own hammers; farther off happenings.ts does. */
  static readonly HEARD_M = 45;
  private readonly contacts = new WeakMap<object, Map<string, number>>();
  private contactS(file: { clips: Record<string, any>; bones: string[] }, clip: string): number {
    let m = this.contacts.get(file);
    if (!m) this.contacts.set(file, (m = new Map()));
    let s = m.get(clip);
    if (s === undefined) m.set(clip, (s = contactFrame(file as any, clip) / file.clips[clip].fps));
    return s;
  }

  /** One side of the old blend as a new clip and time (null: no approved clip). */
  private newSide(p: Person, row: number, file: { clips: Record<string, any>; bones: string[] }): { clip: string; t: number; hold: boolean; rest?: boolean } | null {
    const o = this.oldAt(row);
    const ctx: ClipContext = { role: p.drawRole, carrying: false, praying: p.act === DO_PRAY, speed: p.speed };
    // Step 11a: a fight's own clip (sword, fireball push, shove), played from its start as the rules' swing.
    const ovSide = !!p.ov && o.name === p.ov.name && !!p.ov.as;
    let clip = ovSide ? (p.ov!.as as string) : mapClip(o.name, ctx);
    if (p.sitT !== null && clip === 'kneel' && !ovSide) {
      if (p.sitT < 0) return { clip: 'idle', t: 0, hold: false, rest: true };
      return p.sitT < NOMAD_DOWN_S ? { clip: 'nomad-down', t: p.sitT, hold: true } : { clip: 'nomad-sit', t: p.sitT - NOMAD_DOWN_S, hold: false };
    }
    if (clip === 'kneel' && !ovSide) {
      const row = this.perched.get(p.id)?.row;
      if (row && file.clips['paddle-l']) return rowClip(row, p.loopOff);
      if (kneels(p.wor)) return worshipPose(p.wor);
      // (Just risen: the end of it, while the way they stand fades in.)
      if (p.worUp && p.standName !== 'kneel') return { clip: 'pray-up', t: PRAY_S, hold: true };
    }
    if (!clip) return null;
    // Step 117: everyone has their own walk and run, each kind of warrior its own.
    if (!ovSide) clip = gaitOf(p.drawRole, p.id, p.inFight ? fightGait(p.drawRole, clip) : clip);
    // Step 59: the sick cough where they would stand idle (the clip from the people repo, tools/cough.mjs).
    if (p.sick && coughsFor(clip) && file.clips.cough) clip = 'cough';
    if (ovSide && file.clips[clip]) {
      // Step 25c: the sword and the shove meet the body on the rules' blow (landS after the swing).
      if (clip === 'push' || file.clips[clip].prop?.kind === 'blow') {
        const hitS = this.contactS(file as any, clip);
        return { clip, t: hitS + (p.ov!.t - this.landS(p)) * (p.ov!.rate ?? 1), hold: true };
      }
      return { clip, t: p.ov!.t, hold: true };
    }
    // Step 207: the chant in full: drum up and struck, the whole body in the beat.
    if (clip === 'truth-chant' && file.clips['truth-call']) return { clip: 'truth-call', t: p.idleT * p.rate + p.loopOff, hold: false };
    if (p.heed >= 0 && clip === 'kneel' && file.clips['heed-sway']) return { clip: `heed-sway${heldBy(p.drawRole)}`, t: Math.max(0, p.heed + this.alpha / 10 - HEED_SINK), hold: false };
    const C = file.clips[clip];
    const loopT = p.idleT * p.rate + p.loopOff;
    let t = o.t, hold = !o.loop;
    if (GAITS.has(clip) && clip !== 'dance') {
      t = (p.phase + footShift(clip)) * clipSeconds(C);
      hold = false;
    } else if (o.loop) t = loopT;
    if (clip === 'chop' && p.act === DO_CHOP && !p.buck) t = chopTime(C, p.work + this.alpha, ECONOMY.cutTicks);
    // The log meets the ground (or leaves it) one tick after the rules' tick: the clip starts part-way in.
    if ((clip === 'put-down' || clip === 'pick-up') && p.ov && o.name === p.ov.name) {
      t = p.ov.t + logClipStart(C, clip === 'put-down');
      hold = true;
    }
    if (clip === 'punch') {
      // The strike lands as the rules' blow does (landS after the swing); a held fight stance loops it.
      if (p.ov && o.name === p.ov.name) {
        const land = this.landS(p);
        t = punchStart(file as any, land * 10) + land + (p.ov.t - land) * (p.ov.rate ?? 1);
        hold = true;
      } else hold = false;
    }
    const drawn = livelier(clip, o.name);
    return { clip: file.clips[drawn] ? drawn : clip, t, hold, rest: (o.name.startsWith('idle-') || (p.inFight && o.name === 'club-ready')) && !p.carrying && !p.sick && clip !== 'carry-idle' };
  }

  /** Step 116: this frame's way of standing (off duty, or on guard with an enemy near). */
  private standing(p: Person, clips: Record<string, any>): RestState {
    const s = p.rest;
    const guard = p.inFight || p.foughtTo > this.lookClock ? FIGHT_STAND[p.drawRole] ?? '' : p.guardTo > this.lookClock ? STAND_OF[p.drawRole] ?? '' : '';
    stepRest(s, p.id, p.drawRole, guard, p.restSeen < this.frameNo - 1, this.lastDt * p.rate, (c) => clipSeconds(clips[c]), Math.random, p.drawRole === ROLE_KIN && p.ranS > BREATHLESS_S && Math.random() < 0.45 ? 'rest-breath' : undefined);
    p.ranS = 0;
    p.restSeen = this.frameNo;
    return s;
  }

  /** The new clips for a person this frame: two sides, the blend. */
  private newPose(p: Person, file: { clips: Record<string, any>; bones: string[] }): { a: { clip: string; t: number; hold: boolean }; b: { clip: string; t: number; hold: boolean }; w: number } {
    if (p.ust !== ALIVE || p.gu) {
      // Step 170: in a Night Drake's jaws: arms and legs still going.
      if (this.held.has(p.id)) {
        const s = { clip: 'flee', t: p.fallT * 1.3, hold: false };
        return { a: s, b: s, w: 0 };
      }
      // (A fall is a ragdoll: this shows only when more bodies are drawn than there is room for. They just lie there.)
      const s = { clip: p.ust === DROWNED ? 'drown' : 'die-landed', t: p.fallT, hold: true };
      return { a: s, b: s, w: 0 };
    }
    if (p.sitT !== null) p.sitT += this.lastDt * p.rate;
    let a = this.newSide(p, p.rowA, file);
    let b = p.rowB === p.rowA ? a : this.newSide(p, p.rowB, file);
    let w = p.blend;
    if (!a && !b) {
      const still = mapClip('idle-a', { role: p.drawRole, carrying: p.carrying, praying: false, speed: 0 }) ?? 'idle';
      const idle = { clip: p.sick && coughsFor(still) && file.clips.cough ? 'cough' : still, t: p.idleT * p.rate + p.loopOff, hold: false, rest: !p.sick && !p.carrying };
      a = b = idle;
      w = 0;
    } else if (!a) {
      a = b;
      w = 0;
    } else if (!b) {
      b = a;
      w = 0;
    }
    if (a!.rest || b!.rest) {
      const s = this.standing(p, file.clips);
      const now = { clip: s.clip, t: s.t, hold: false };
      // Only standing: both ways of standing while one changes into the other. With a gait or a blow: the present one.
      const only = (a!.rest && b!.rest) || (a!.rest && w <= 0) || (b!.rest && w >= 1);
      if (only) return s.prev ? { a: { clip: s.prev, t: s.prevT, hold: false }, b: now, w: restBlend(s) } : { a: now, b: now, w: 0 };
      return { a: a!.rest ? now : a!, b: b!.rest ? now : b!, w };
    }
    return { a: a!, b: b!, w };
  }

  /**
   * Step 58 (dead blending): whether this frame's clips cut away from last frame's in a way a cross-fade doesn't
   * cover: a clip that was showing (weight over 6 %) loses more than 30 % of its weight in one frame, or a one-shot
   * clip jumps in time (restarted, or skipped ahead). Then the bone pass fades from the pose they had, still moving,
   * over deadDur (shorter in a fight and when knocked over).
   */
  private poseSwitched(p: Person, pose: { a: { clip: string; t: number; hold: boolean }; b: { clip: string; t: number; hold: boolean }; w: number }): boolean {
    const L = p.lastPose;
    const dt = this.lastDt;
    const sw = !!L && L.frame === this.frameNo - 1 && poseCut(L, pose, dt);
    if (sw) {
      p.deadT = 0;
      // (Up from the ground and off at once: a longer way than most.)
      p.deadDur = p.ust !== ALIVE ? 0.2 : p.inFight ? 0.18 : L!.a === 'nomad-sit' ? 0.55 : /^(kneel|pray|paddle)/.test(L!.a) ? 0.45 : 0.3;
    } else p.deadT += dt;
    p.lastPose = { a: pose.a.clip, at: pose.a.t, ah: pose.a.hold, b: pose.b.clip, bt: pose.b.t, bh: pose.b.hold, w: pose.w, frame: this.frameNo };
    return sw;
  }

  /** Hands one person to the new people's view: pose, place (dancers circle the fire), looks, props. False when full. */
  private drawNew(p: Person, d: number, nearW: number): boolean {
    const V = this.newView!;
    if (V.full) return false;
    const t0 = performance.now();
    const sex: Sex = p.look.man ? 'man' : 'woman';
    const S = V.a.sexes[sex];
    const F = S.file;
    const pose = this.newPose(p, F);
    const [a0, a1, fa] = frameAt(F.clips[pose.a.clip], pose.a.t, pose.a.hold);
    const [b0, b1, fb] = frameAt(F.clips[pose.b.clip], pose.b.t, pose.b.hold);
    // Step 150: a ragdoll's pose in place of the clips (which only say what is held).
    const q = this.leaning(p, this.frameQuat(p, this.newQ));
    const scale = this.scaleOf(p) * (this.held.get(p.id)?.k ?? 1);
    const tf = performance.now();
    const body = p.tumble && !this.held.has(p.id) && !V.bodiesFull ? drawFall(p.tumble, V.a, sex, q, p.feet, scale, p.foughtTo > this.lookClock ? FIGHT_STAND[p.drawRole] : '') : undefined;
    p.drawnM = p.feet.length() - R;
    if (body) this.newMs.falls += performance.now() - tf;
    let switched = this.poseSwitched(p, pose);
    if (body) switched = false;
    if (p.tumbleCut) {
      // Into the fall: a moment's fade (the pose is already the same). Out of it: from the last of the get-up.
      p.tumbleCut = false;
      switched = true;
      p.deadT = 0;
      p.deadDur = body ? 0.08 : 0.25;
    }
    const lead = pose.w >= 0.5 ? pose.b : pose.a;
    const leadF = pose.w >= 0.5 ? b0 : a0;
    const L = S.headLook, ra = (S.start[pose.a.clip] + a0) * 2, rb = (S.start[pose.b.clip] + b0) * 2;
    this.lookAbout(p, d, lead.clip, L[ra] + (L[rb] - L[ra]) * pose.w, L[ra + 1] + (L[rb + 1] - L[ra + 1]) * pose.w);
    const slot = V.slot(sex, S.start[pose.a.clip] + a0, S.start[pose.a.clip] + a1, fa, S.start[pose.b.clip] + b0, S.start[pose.b.clip] + b1, fb, pose.w, { id: p.id, since: p.deadT, dur: p.deadDur, switched }, body ? undefined : p.look3, body ? undefined : this.footing(p, d, lead.clip, S, pose, a0, b0), body);
    let turned = !!body;
    // The dance travels forward (1.08 m/s): away from a Campfire (the debug key), drawn, the dancers turn round the fire's centre at that speed.
    if (p.act === DO_DANCE && !p.ring && p.acting && p.ust === ALIVE && p.speed < 0.3 && (pose.a.clip === 'dance' || pose.b.clip === 'dance')) {
      turned = true;
      const c = p.face;
      const r = Math.max(1, p.dir.angleTo(c) * R);
      p.danceA = (p.danceA + (this.lastDt * F.clips.dance.speed * this.scaleOf(p)) / r) % (Math.PI * 2);
      p.dir.applyAxisAngle(c, p.danceA).normalize();
      p.head.crossVectors(c, p.dir).addScaledVector(p.dir, -0).normalize();
      p.head.addScaledVector(p.dir, -p.head.dot(p.dir)).normalize();
      p.groundM = this.ground(p.dir.x, p.dir.y, p.dir.z);
      p.feet.copy(p.dir).multiplyScalar(R + p.groundM);
    } else p.danceA = 0;
    // (Only a dancer has moved on since the turn worked out above, and a fall may have used it.)
    if (turned) q.copy(this.leaning(p, this.frameQuat(p, this.leadQ), false));
    const jaws = this.held.get(p.id);
    if (jaws) {
      p.feet.copy(jaws.p);
      q.copy(jaws.q);
    }
    // Work effects: chips as the axe bites (near), the levelling jump's dust.
    const C = F.clips[lead.clip];
    let dust = 0;
    if (C?.prop?.kind === 'dust') {
      const k = (((leadF / C.frames - C.prop.land) % 1) + 1) % 1;
      const x = k < 0.45 ? 1 - k / 0.45 : 0;
      dust = 0.9 * x * x;
    }
    if (lead.clip.startsWith('chop') && d < 45 && p.evName === lead.clip && leadF < p.evF) {
      const pl = S.chop;
      this.fx.burst('chip', p.feet.clone().addScaledVector(p.head, Math.max(0.2, pl.dist - 0.17)).addScaledVector(p.dir, pl.height), 8, null, 1);
    }
    // Step 198: the hammer's blow and the levelling jump's landing are heard as they are seen.
    if (this.heard && d < KinView.HEARD_M && p.evName === lead.clip && p.acting && !this.spears.has(p.id)) {
      const dig = C?.prop?.kind === 'dust', at = dig ? C.prop.land * C.frames : lead.clip.startsWith('hammer') ? this.contactS(F, lead.clip) * C.fps : -1;
      if (at >= 0 && (leadF >= p.evF ? p.evF < at && leadF >= at : p.evF < at || leadF >= at)) this.heard(dig ? 'dig' : 'hammer', p.feet, p.id);
    }
    p.evName = lead.clip;
    p.evF = leadF;
    p.item = { sex, clip: pose.a.clip, frame: a0, frame1: a1, frac: fa, clipB: pose.b.clip, frameB: b0, frameB1: b1, fracB: fb, blend: pose.w, scale, body };
    // The carried log goes (or comes) on the new clip's own ground frame, not the old clip's half-way mark.
    if (p.ov && (p.ov.name === 'put-down' || p.ov.name === 'pick-up')) {
      const LC = F.clips[p.ov.name], down = p.ov.name === 'put-down';
      p.carryVis = (p.ov.t + logClipStart(LC, down) < logRestFrame(LC, down) / LC.fps) !== p.carrying;
    }
    const t1 = performance.now();
    const item: PeopleItem = {
      slot, id: p.id, sex, outfit: outfitOf(p.drawRole), feet: p.feet, q, scale, tribe: p.drawTribe,
      tint: 0.92 + 0.14 * seedU(p.id * 2654435761, 32), hair: 0.75 + 0.5 * seedU(p.id * 2654435761, 33) + (p.drawRole === ROLE_WANDERER ? GREY_HAIR : 0),
      seen: this.frus.intersectsSphere(this.frusS.set(this.frusS.center.copy(p.feet).addScaledVector(p.dir, 0.9 * scale), (body ? (p.windFly && p.ust === FLYING ? 9 : 3.5) : 1.4) * scale)),
      near: nearW, fade: p.fadeMul < 0.999 ? Math.max(0.001, p.fadeMul) : 1, veil: this.zapped.has(p.id) ? -1.02 - this.zapped.get(p.id)! : this.called.has(p.id) ? this.called.get(p.id)! : (this.stepping.get(p.id)?.light ?? 0) > 0 ? steppingVeil(this.stepping.get(p.id)!) : (this.shades.get(p.id)?.veil ?? 0) > 0 && p.veilW <= 0 ? this.shades.get(p.id)!.veil : p.veilW > 0 ? p.veilW : p.feverW > 0.01 ? 1 + p.feverW : p.sickW > 0.01 ? 5 + p.sickW : 0,
      clip: pose.a.clip, frame: a0, clipB: pose.b.clip, frameB: b0, blend: pose.w, frame1: a1, frac: fa, frameB1: b1, fracB: fb, drop: p.slope.drop,
      body, carry: p.carryVis && !body, basket: p.basket, yoke: this.yokes.has(p.id), spear: this.spears.has(p.id), workProp: p.act !== DO_GATHER && !body, dust, blade: p.blade && (p.ust !== ALIVE || !!p.gu || !!p.tumble), flame: p.drawRole === ROLE_EMBER && !this.shades.get(p.id)?.y ? p.fire * (this.stepping.get(p.id)?.there ?? 1) : 0, distance: d,
      torch: this.torchOf(p),
      hl: p.id === this.hoverId && p.id >= 0 ? 1 : 0,
    };
    // Step 258: the dead lose their colour, and in the end sink into the ground.
    if (p.ust === DEAD && !this.held.has(p.id)) {
      const left = remains(deadS(p.secLeft));
      item.drain = left.drain;
      if (left.sink) item.feet = p.feet.clone().addScaledVector(p.dir, -left.sink);
    }
    V.add(item);
    const t2 = performance.now();
    this.newMs.crowd += t1 - t0;
    this.newMs.props += t2 - t1;
    return true;
  }
  private readonly newQ = new THREE.Quaternion();
  private readonly leadQ = new THREE.Quaternion();

  /**
   * Step 117: the person's frame leaning into a turn, a start or a stop (about the feet); a body on the ground lies along
   * the slope.
   */
  private leaning(p: Person, q: THREE.Quaternion, step = true): THREE.Quaternion {
    const l = p.body;
    if (step) {
      const dt = this.lastDt;
      const acc = dt > 0 ? (p.speed - p.speedWas) / dt : 0;
      p.speedWas = p.speed;
      if (p.speed > 2.5) p.ranS += dt;
      if (p.ust === ALIVE) stepLean(l, dt, p.speed, acc, p.speed > 0.8 ? p.turnRate : 0);
      else {
        // Eased onto the lie of the land.
        const flat = p.rag || p.tumble || p.ust === FLYING || p.ust === DROWNED, k = 1 - Math.exp(-dt * 5);
        l.x += ((flat ? 0 : -Math.atan(p.slope.z)) - l.x) * k;
        l.y += ((flat ? 0 : -Math.atan(p.slope.x)) - l.y) * k;
        l.vx = l.vy = 0;
      }
    }
    if (Math.abs(l.x) + Math.abs(l.y) < 1e-3) return q;
    return q.multiply(this.leanQ.set(l.x / 2, 0, -l.y / 2, 1).normalize());
  }
  private readonly leanQ = new THREE.Quaternion();

  /**
   * Step 117: near the camera, the slope under a person (eased) and how far their hips come down so that both feet reach
   * the ground; the bone pass then bends each leg to it. Undefined: flat, far off, or not on their feet.
   */
  private footing(p: Person, d: number, clip: string, S: { propBones: Record<string, Float32Array>; start: Record<string, number> }, pose: { a: { clip: string }; b: { clip: string }; w: number }, fa: number, fb: number): { x: number; z: number; drop: number } | undefined {
    const s = p.slope;
    const lying = p.ust === DEAD || p.ust === DOWN;
    const stands = p.ust === ALIVE && !p.gu && !p.lift && !p.sink && !p.floating && !this.stepping.get(p.id)?.y && !this.shades.get(p.id)?.y && !this.perched.has(p.id) && onFeet(clip);
    let x = 0, z = 0;
    if (d < 45 && (stands || lying)) {
      const h = 0.35 / R, u = p.dir, f = p.head, l = this.sideV.crossVectors(u, f);
      const g = (v: THREE.Vector3, k: number): number => this.ground(u.x + v.x * k, u.y + v.y * k, u.z + v.z * k);
      const lim = (a: number): number => Math.max(-SLOPE_MAX, Math.min(SLOPE_MAX, a));
      x = lim((g(l, h) - g(l, -h)) / 0.7);
      z = lim((g(f, h) - g(f, -h)) / 0.7);
    }
    const k = 1 - Math.exp(-this.lastDt * (lying || stands ? 12 : 6));
    s.x += (x - s.x) * k;
    s.z += (z - s.z) * k;
    s.drop = 0;
    if (lying || Math.abs(s.x) + Math.abs(s.z) < 0.01) return undefined;
    const at = (bone: string, e: number): number => {
      const B = S.propBones[bone];
      const a = B[(S.start[pose.a.clip] + fa) * 16 + e];
      return a + (B[(S.start[pose.b.clip] + fb) * 16 + e] - a) * pose.w;
    };
    s.drop = hipDrop(at('foot_l', 12), at('foot_l', 14), at('foot_r', 12), at('foot_r', 14), s.x, s.z);
    return s;
  }
  private readonly sideV = new THREE.Vector3();

  /** Step 116: this view's clock (s) for guards; the people drawn this frame. */
  private lookClock = 0;
  private around: readonly Person[] = [];
  private readonly lookV = new THREE.Vector3();
  private readonly lookQ = new THREE.Quaternion();

  /**
   * Step 116: where a person looks (near the camera): at the one speaking or listening, a fight, whoever walks by,
   * an enemy, now and then a neighbour; else wherever their own clip looks. The turn is added to the clip's in the bone
   * pass, eased. A warrior with an enemy near also takes up its guard. Only from what the player sees: nobody hidden
   * by the fog, and a disguised Shade counts as the Kin it looks like.
   */
  private lookAbout(p: Person, d: number, clip: string, clipYaw: number, clipPitch: number): void {
    const l = p.look3, dt = this.lastDt;
    let to: [number, number] | null = null;
    const alive = p.ust === ALIVE && p.id !== -1;
    if (alive && d < 60 && (this.frameNo + p.id) % 24 === 0 && STAND_OF[p.drawRole] !== undefined) {
      const e = this.nearest(p, GUARD_M, (o) => this.foes(p, o));
      if (e) p.guardTo = this.lookClock + GUARD_HOLD_S;
    }
    if (alive && p.swayed) to = [p.swayed * 1.6, 0.3 - clipPitch]; // (a dreaming head, tipped to the sway)
    // (Step 225: at worship the clip alone moves the head.)
    else if (alive && d < 45 && !kneels(p.wor) && looksAbout(clip)) {
      p.eyeT -= dt;
      if (p.eyeT <= 0) this.pickLook(p);
      const o = p.eyeOn >= 0 ? this.people.get(p.eyeOn) : undefined;
      if (o && o.ust === ALIVE && !o.inside && !this.hidden.has(o.id)) {
        const v = this.lookV.copy(o.feet).addScaledVector(o.dir, 1.55).sub(p.feet).addScaledVector(p.dir, -1.6).applyQuaternion(this.frameQuat(p, this.lookQ).invert());
        to = lookTurn(v.x, v.y, v.z, clipYaw, clipPitch);
      }
    }
    const k = 1 - Math.exp(-dt * 5.5);
    // A nod in a talk: the head dips and comes back (0.6 s).
    const nod = alive && p.group && p.nodT >= 0 ? Math.sin((Math.PI * p.nodT) / 0.6) * (p.speaking ? 0.1 : 0.17) : 0;
    l.x += ((to ? to[0] : 0) - l.x) * k;
    l.y += ((to ? to[1] : 0) + nod - l.y) * (nod ? Math.min(1, k * 2.5) : k);
    // The head tips a little into its turn.
    l.z += ((to ? -to[0] * 0.08 : 0) - l.z) * k;
  }

  /**
   * Step 225: someone with nothing to do near their own Shaman kneels to her (worship.ts). Twice a second they look
   * whether she is near and whether all is quiet, only from what the player sees: nobody kneels towards a Shaman
   * hidden from the player, and a Shade nobody has seen through raises no alarm and worships as the Kin it looks like.
   */
  private worship(p: Person, u: Unit, tick: number, dt: number): void {
    const s = p.wor, was = kneels(s);
    if (p.worUp && p.swapT >= 0.6) p.worUp = false;
    if (p.worHead && (u.walking || p.inFight || p.speed > 0.3 || p.act || p.faceTo || p.h1.dot(p.worWas) < 0.999)) p.worHead = null;
    const grief = p.griefTo > this.lookClock;
    if (!this.leaders.length && s.phase === 'off' && !grief) return;
    if (!mayWorship(u, tick) || p.inFight || p.act || !this.isNew(p) || this.hidden.has(p.id)) {
      if (s.phase !== 'off') breakWorship(s);
      p.worSee.want = false;
      return;
    }
    p.worT -= dt;
    const see = p.worSee;
    if (p.worT <= 0) {
      p.worT = 0.4 + Math.random() * 0.2;
      const tribe = (followsTribe(u) + p.tribeShift) % 4, r = facesHer(s) ? WORSHIP_END_M : WORSHIP_M;
      const her = this.leaders.find((l) => l.tribe === tribe && l.feet.distanceToSquared(p.feet) < r * r);
      see.alarm = !!her && this.alarmed(p, tribe);
      see.want = !!her && !see.alarm;
      see.still = !!her && her.still;
      if (her) p.worAt.copy(her.feet).sub(p.feet);
    }
    // Step 258: her own people round a fallen Shaman: on their knees, their faces to her.
    if (grief) { see.want = see.still = true; see.alarm = false; p.worAt.copy(p.griefAt).sub(p.feet); if (s.phase === 'wait') s.left = Math.min(s.left, 1.2); }
    if (s.phase === 'off' && (p.speed > 0.15 || p.ov)) return;
    const f = this.worshipV.copy(p.worAt).addScaledVector(p.dir, -p.worAt.dot(p.dir)).normalize();
    stepWorship(s, {
      want: see.want, still: see.still, alarm: see.alarm, down: p.stance === 'kneel',
      off: Math.acos(Math.max(-1, Math.min(1, f.dot(p.head)))), leaves: leavesIn(u),
    }, dt * p.rate, Math.random);
    if (was && s.phase === 'off') {
      // Risen: they go on facing her until something else turns them.
      p.worUp = true;
      p.worHead = p.head.clone();
      p.worWas.copy(p.h1);
    }
  }
  private readonly worshipV = new THREE.Vector3();

  /** Step 225: how someone worships now ('off' when they don't); whether they are on their knees. */
  worshipOf(id: number): string { return this.people.get(id)?.wor.phase ?? 'off'; }
  readonly kneeling = (id: number): boolean => { const p = this.people.get(id); return !!p && kneels(p.wor); };

  /** Step 225: whether the player sees an enemy of this tribe near someone. */
  private alarmed(p: Person, tribe: number): boolean {
    const r = WORSHIP_ALARM_M * WORSHIP_ALARM_M;
    return this.leaders.some((l) => l.tribe !== tribe && l.feet.distanceToSquared(p.feet) < r) ||
      this.nearest(p, WORSHIP_ALARM_M, (o) => o.drawTribe !== tribe && o.drawRole !== ROLE_WANDERER && !(o.disguisedAs >= 0 && o.disguisedAs === tribe)) !== null;
  }

  /** Enemies as the player sees them (not Wanderers; a disguise is believed). */
  private foes(p: Person, o: Person): boolean {
    return o.drawTribe !== p.drawTribe && o.drawRole !== ROLE_WANDERER && !(o.disguisedAs >= 0 && o.disguisedAs === p.tribe);
  }

  /** The nearest other person within r metres that `ok` takes. */
  private nearest(p: Person, r: number, ok: (o: Person) => boolean): Person | null {
    let best = r * r, at: Person | null = null;
    for (const o of this.around) {
      if (o === p || o.ust !== ALIVE || o.inside || this.hidden.has(o.id)) continue;
      const dd = o.feet.distanceToSquared(p.feet);
      if (dd < best && dd > 0.04 && ok(o)) {
        best = dd;
        at = o;
      }
    }
    return at;
  }

  /** Whom to look at next, and for how long. */
  private pickLook(p: Person): void {
    p.eyeT = 1.2 + Math.random() * 2.6;
    p.eyeOn = -1;
    if (p.inFight) {
      p.eyeT = 0.4;
      p.eyeOn = this.nearest(p, 6, (o) => this.foes(p, o))?.id ?? -1;
      return;
    }
    if (p.group && p.mode === 'idle') {
      if (!p.speaking) {
        // Mostly the speaker, sometimes away.
        p.eyeOn = Math.random() < 0.85 ? p.listenTo : -1;
        p.eyeT = 0.8 + Math.random() * 2;
        return;
      }
      const was = p.lookAt;
      const mates = this.around.filter((o) => o !== p && o.group === p.group);
      if (mates.length) p.lookAt = p.eyeOn = mates[(mates.findIndex((o) => o.id === was) + 1) % mates.length].id;
      return;
    }
    const walking = p.speed > 0.4, x = Math.random();
    if (p.guardTo > this.lookClock && x < 0.85) p.eyeOn = this.nearest(p, GUARD_M + 4, (o) => this.foes(p, o))?.id ?? -1;
    if (p.eyeOn < 0 && x < 0.75) p.eyeOn = this.nearest(p, 25, (o) => o.inFight)?.id ?? -1;
    if (p.eyeOn < 0 && x < (walking ? 0.3 : 0.6)) p.eyeOn = this.nearest(p, 6, (o) => walking || o.speed > 0.4)?.id ?? -1;
    if (p.eyeOn < 0 && !walking && x < 0.2) p.eyeOn = this.nearest(p, 3.5, () => true)?.id ?? -1;
  }

  /** Step 21: towards the sun (world, unit): main sets it each frame. Kin carry torches where it is dark. */
  readonly sunDir = new THREE.Vector3(0, 1, 0);

  /**
   * Step 21b: a Kin's hip lantern (0..1, its size): lit one by one as dusk deepens where they stand (each at their own
   * moment), strapped to the left hip so it stays on through work, carrying and prayer; gone with them into a Hut.
   */
  private torchOf(p: Person): number {
    if (p.drawRole !== 0 || p.ust !== ALIVE) return 0;
    const mu = p.dir.dot(this.sunDir);
    const dark = Math.min(1, Math.max(0, (0.06 - mu) / 0.16));
    const at = 0.15 + 0.55 * seedU(p.id * 2654435761, 41);
    const t = Math.min(1, Math.max(0, (dark - at) / 0.12));
    return t * Math.min(1, p.fadeMul);
  }

  /** Step 21: the hip lanterns' flames for the shared fire light list (the nearest get real light there). */
  torchLights(out: FireSource[]): void {
    const V = this.newView;
    if (!V) return;
    const A = V.torchAt;
    for (let k = 0; k < V.torchN; k++) {
      const s = A[k * 5 + 3], c = TRIBE_LIGHT[A[k * 5 + 4] & 3]; // step 108: tinted with the tribe's colour
      const kk = 3.0 * s;
      out.push({ x: A[k * 5], y: A[k * 5 + 1], z: A[k * 5 + 2], r: kk * c[0], g: kk * c[1], b: kk * c[2], range: 6, flicker: 0.32, seed: k * 1.31 + 0.5 });
    }
  }
  private readonly frus = new THREE.Frustum();
  private readonly frusM = new THREE.Matrix4();
  private readonly frusS = new THREE.Sphere();

  private write(b: Batch, p: Person, q: THREE.Quaternion, iA: number[], fade: number): void {
    const A = b.inst.array as Float32Array;
    const L = p.look;
    const hairPack = L.hair + 16 * L.beard + 64 * L.body;
    const looks = Math.min(3.999, L.hairTone) + 4 * (L.neck + 4 * (L.necklace ? 1 : 0) + 8 * (L.pouch ? 1 : 0)) + (p.carryVis ? 64 : 0) + 128 * p.prop;
    // In place, no temporary array (every person, every batch, every frame).
    const o = b.n * INST_STRIDE;
    A[o] = p.feet.x; A[o + 1] = p.feet.y; A[o + 2] = p.feet.z; A[o + 3] = p.drawTribe + 4 * p.drawRole + Math.min(0.999, L.tint);
    A[o + 4] = q.x; A[o + 5] = q.y; A[o + 6] = q.z; A[o + 7] = q.w;
    A[o + 8] = iA[0]; A[o + 9] = iA[1]; A[o + 10] = iA[2]; A[o + 11] = iA[3];
    A[o + 12] = L.skin + (L.paint ? 8 : 0); A[o + 13] = hairPack; A[o + 14] = looks;
    A[o + 15] = Math.min(1.999, fade) + 2 * Math.round((L.stride - 0.9) * 250) + (L.furPiece ? 128 : 0) + 256 * p.logKind;
    b.n++;
  }

  private finish(b: Batch): void {
    b.geom.instanceCount = b.n;
    b.mesh.visible = b.n > 0;
    if (b.n > 0) {
      b.inst.clearUpdateRanges();
      b.inst.addUpdateRange(0, b.n * INST_STRIDE);
      b.inst.needsUpdate = true;
    }
  }

  private readonly toScreen = new THREE.Matrix4();
  /** Screen positions of everyone (for box selection), and world feet. */
  screenPositions(camera: THREE.Camera, w: number, h: number): { id: number; x: number; y: number; feet: number[]; ph: number }[] {
    const out: { id: number; x: number; y: number; feet: number[]; ph: number }[] = [];
    const v = new THREE.Vector3(), t = new THREE.Vector3();
    // (Vector3.project with its two matrices made one, once for everybody.)
    const M = this.toScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    for (const p of this.people.values()) {
      if (p.id < 0 || this.hidden.has(p.id)) continue;
      v.copy(p.dir).multiplyScalar(R + p.groundM + 0.9).applyMatrix4(M);
      if (v.z > 1) continue;
      // 13a-fix: the person's height on screen (px), for a click that must be on the person itself.
      t.copy(p.dir).multiplyScalar(R + p.groundM + 1.8).applyMatrix4(M);
      const ph = 2 * Math.hypot(((t.x - v.x) / 2) * w, ((t.y - v.y) / 2) * h);
      out.push({ id: p.id, x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, feet: p.feet.toArray(), ph });
    }
    return out;
  }

  /** Step 258: those who have just died, as drawn (the breath of spirit that leaves them); the same list each time. */
  leaving(): readonly Wisp[] {
    this.gone.length = 0;
    for (const p of this.people.values()) {
      if (p.id < 0 || p.ust !== DEAD || this.hidden.has(p.id) || this.held.has(p.id)) continue;
      const t = deadS(p.secLeft) - 0.55;
      if (t <= 0 || t >= WISP_S) continue;
      const at = this.isNew(p) && p.tumble ? this.boneAt(p, 'spine_02', new THREE.Vector3()) : p.feet.clone();
      this.gone.push({ id: p.id, at, tribe: p.drawTribe, t });
    }
    return this.gone;
  }
  private readonly gone: Wisp[] = [];

  /**
   * Step 258: a Spiritcaller has fallen: her own people near by go down on their knees, and those of whoever felled her
   * cheer. Only those with nothing else to do; one still fighting joins in when it is over.
   */
  moved(at: THREE.Vector3, hers: number, slayer: number): void {
    for (const p of this.people.values()) {
      if (p.id < 0 || p.ust !== ALIVE || p.feet.distanceToSquared(at) > MOVED_M * MOVED_M) continue;
      if (p.tribe === hers) { p.griefTo = this.lookClock + GRIEF_S; p.griefAt.copy(at); }
      else if (p.tribe === slayer) p.cheerTo = this.lookClock + 0.9 + CHEER_S * (0.7 + 0.3 * Math.random());
    }
  }
  /** Who cheers: an arm (and what is in it) thrown up, or a leap, over and over, each in their own time. */
  private cheer(p: Person, u: Unit): void {
    const left = p.cheerTo - this.lookClock;
    if (left <= 0 || left > CHEER_S || p.ov || p.ust !== ALIVE || p.speed > 0.3 || p.act || u.walking || u.foeU || u.foeB || u.inside || u.vessel || u.carrying || kneels(p.wor) || p.tumble || !this.isNew(p) || p.swapT < 0.2 + 0.5 * seedU(p.id, 77)) return;
    p.cheerN++;
    const jump = (p.cheerN + p.id) % 3 !== 0;
    p.ov = jump ? { name: 'wave', t: 0, as: 'jump', dur: 0.8 } : { name: 'wave', t: 0.25, as: 'wave', dur: 1.7 };
  }

  /** Step 102: every person drawn standing or moving (not those indoors; down: also the knocked over, step 258): where the feet are, and the tribe shown. */
  forShown(each: (id: number, feet: THREE.Vector3, tribe: number) => void, down = false): void {
    for (const p of this.people.values()) if (p.id >= 0 && (p.ust === ALIVE || (down && (p.ust === DOWN || p.ust === FLYING))) && p.eveFade > 0.5 && !this.hidden.has(p.id)) each(p.id, p.feet, p.drawRole === ROLE_WANDERER ? -1 : p.drawTribe);
  }

  /** Step 11a: where a person's health bar goes (world, over the head), or null when not drawn. */
  headOf(id: number, out: THREE.Vector3): THREE.Vector3 | null {
    const p = this.people.get(id);
    if (!p || p.id < 0) return null;
    // Step 207: over the head as it is drawn, bent, knocked back or on the ground.
    if (this.isNew(p) && (p.inFight || p.tumble) && p.lastPose) return this.boneAt(p, 'head', out).addScaledVector(p.dir, 0.42);
    return out.copy(p.dir).multiplyScalar(R + p.groundM + 2.05);
  }

  /** Trance Song: where someone's head is as drawn, the ways of its crown and face, and the hand that strikes. */
  headPose(id: number): HeadPose | null {
    const p = this.people.get(id);
    if (!p || p.id < 0 || !this.newView || !this.isNew(p)) return null;
    const a = this.newView.a, sex: Sex = p.look.man ? 'man' : 'woman', S = a.sexes[sex], data = a.boneTex.image.data as Float32Array, k = S.rig.at.head * 8;
    const turn = (clip: string, t: number, hold: boolean, w: number, out: THREE.Quaternion): void => {
      const o = (a.rowBase[sex] + S.start[clip] + frameAt(S.file.clips[clip], t, hold)[0]) * S.cols * 8 + k, s = data[o] * out.x + data[o + 1] * out.y + data[o + 2] * out.z + data[o + 3] * out.w < 0 ? -w : w;
      out.set(out.x + data[o] * s, out.y + data[o + 1] * s, out.z + data[o + 2] * s, out.w + data[o + 3] * s);
    };
    // (The bone's own axes: as the head is held standing, crown up and face ahead.)
    const rest = (this.headRest[sex] ??= (() => { const q = new THREE.Quaternion(0, 0, 0, 0); turn('idle', 0, false, 1, q); return q.normalize().invert(); })());
    const q = new THREE.Quaternion(0, 0, 0, 0), L = p.lastPose;
    if (p.tumble) q.set(p.tumble.pose[k], p.tumble.pose[k + 1], p.tumble.pose[k + 2], p.tumble.pose[k + 3]);
    else if (L) { turn(L.a, L.at, L.ah, 1 - L.w, q); turn(L.b, L.bt, L.bh, L.w, q); } else q.copy(rest).invert();
    q.normalize().multiply(rest).premultiply(p.tumble ? p.tumble.drawnQ : this.frameQuat(p));
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q), fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    return { at: this.boneAt(p, 'head', new THREE.Vector3()).addScaledVector(up, 0.09).addScaledVector(fwd, 0.02), up, fwd, hand: this.boneAt(p, 'hand_r', new THREE.Vector3()) };
  }
  private readonly headRest: Partial<Record<Sex, THREE.Quaternion>> = {};

  /** Tools: one person's drawn feet position (world) and heading. */
  personAt(id: number): { feet: number[]; head: number[]; dir: number[]; speed: number; mode: string } | null {
    const p = this.people.get(id);
    return p ? { feet: p.feet.toArray(), head: p.head.toArray(), dir: p.dir.toArray(), speed: p.speed, mode: p.mode } : null;
  }
}
