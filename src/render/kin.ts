import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { loadTerrainTextures, type TerrainTextures } from './terrainTextures';
import { decodeBC3 } from './bcDecode';
import { CUTOUT_LAYER } from './trees';
import { SHADOW_LAYER, TRIBE_DYES } from './buildings';
import { HAIR_TONES, kinLook, SKIN_TONES, type KinLook } from './kinLook';
import { R } from './terrainMath';
import type { Unit } from '../sim/units';
import { SPHERE_UNITS } from '../sim/cube';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const {
  abs, atan, attribute, fwidth, clamp, cross, dFdx, dFdy, dot, float, floor, Fn, fract, int, interleavedGradientNoise, inverseSqrt, ivec2,
  cameraPosition, length, max, min, mix, normalize, screenCoordinate, sin, smoothstep, step, texture, textureLoad, transformNormalToView, uniform,
  uniformArray, varying, vec2, vec3, vec4,
} = tsl as any;

// ---------------------------------------------------------------- assets

export interface KinManifest {
  floatsPerVertex: number;
  kinds: Record<string, number>;
  bones: { name: string; parent: number }[];
  fps: number;
  framesPerBody: number;
  clips: { name: string; kind: string; loop: boolean; frames: number; rows: number; start: number; speed: number; speeds: number[]; contacts: string; source: string }[];
  bodies: { name: string; man: boolean; height: number; age: number; head: number[][]; crown: number[]; eyes: number[]; lods: { vOff: number; vCount: number; iOff: number; iCount: number }[] }[];
  layout: Record<'vertices' | 'bones' | 'indices' | 'anim', { offset: number; bytes: number }>;
  hairStyles: string[];
  beardBase: number;
  carryStyle: number;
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
    fetch(`${base}units/kin.json`).then((r) => r.json() as Promise<KinManifest>),
    fetch(`${base}units/kin.bin`).then((r) => r.arrayBuffer()),
    loadTerrainTextures(renderer, software, 'unit'),
    fetch(`${base}textures/unitcards.json`).then((r) => r.json() as Promise<CardManifest>),
    fetch(`${base}textures/faces.json`).then((r) => r.json() as Promise<FaceManifest>),
  ]);
  const faceData = await Promise.all((['colour', 'shape'] as const).map(async (k) => new Uint8Array(await (await fetch(`${base}textures/${faceManifest.files[k].file}`)).arrayBuffer())));
  const L = manifest.layout;
  const info = cardManifest.files.colour;
  const data = new Uint8Array(await (await fetch(`${base}textures/${info.file}`)).arrayBuffer());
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
type Q4 = [number, number, number, number];
type V3 = [number, number, number];

function halfToFloat(h: number): number {
  const s = h & 0x8000 ? -1 : 1;
  const e = (h >> 10) & 0x1f;
  const m = h & 0x3ff;
  if (e === 0) return s * m * 2 ** -24;
  if (e === 31) return m ? NaN : s * Infinity;
  return s * (1 + m / 1024) * 2 ** (e - 15);
}
const qmul = (a: readonly number[], b: readonly number[]): Q4 => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
function qrot(q: readonly number[], v: readonly number[]): V3 {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}
function qnorm(q: number[]): Q4 {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
function nlerp(a: readonly number[], b: readonly number[], t: number): Q4 {
  const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  return qnorm([a[0] + (b[0] * s - a[0]) * t, a[1] + (b[1] * s - a[1]) * t, a[2] + (b[2] * s - a[2]) * t, a[3] + (b[3] * s - a[3]) * t]);
}
function fromTo(a: readonly number[], b: readonly number[]): Q4 {
  const la = Math.hypot(a[0], a[1], a[2]), lb = Math.hypot(b[0], b[1], b[2]);
  const ax = a[0] / la, ay = a[1] / la, az = a[2] / la, bx = b[0] / lb, by = b[1] / lb, bz = b[2] / lb;
  const d = ax * bx + ay * by + az * bz;
  if (d < -0.9999) return [1, 0, 0, 0];
  return qnorm([ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx, 1 + d]);
}
const axisAngle = (ax: readonly number[], a: number): Q4 => [ax[0] * Math.sin(a / 2), ax[1] * Math.sin(a / 2), ax[2] * Math.sin(a / 2), Math.cos(a / 2)];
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
 * The Kin material. posed: the close detail level (each instance reads its own row of the CPU-made pose texture,
 * with IK and the code layers); otherwise the crowd (two clips from the baked animation texture, each between two
 * frames, blended).
 */
function kinMaterial(a: KinAssets, anim: THREE.Texture, pose: THREE.Texture, posed: boolean): THREE.MeshStandardNodeMaterial {
  const K = a.manifest.kinds;
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0 });
  const iP = attribute('iP', 'vec4'), iQ = attribute('iQ', 'vec4'), iA = attribute('iA', 'vec4'), iL = attribute('iL', 'vec4');
  const pos = attribute('position', 'vec3'), nrm = attribute('normal', 'vec3');
  const kA = attribute('kA', 'vec4'), kS = attribute('kS', 'vec2');
  const bI = attribute('bI', 'vec4'), bW = attribute('bW', 'vec4');
  // iL.y = hair + 16 beard + 64 body; iL.z = hair tone + 4 necklace + 64 carrying.
  const body = floor(iL.y.add(0.5).div(64));
  const rest = iL.y.sub(body.mul(64));
  const beardS = floor(rest.add(0.5).div(16));
  const hairS = floor(rest.sub(beardS.mul(16)).add(0.5));
  const col0 = int(body.mul(TEX_W));
  // Which pieces this person wears: hair style, beard, the log bundle while carrying.
  const style = kS.y;
  const carry = step(63.5, iL.z);
  const shown = max(
    max(step(style, 0.5), step(abs(style.sub(hairS)), 0.5).mul(step(style, 9.5))),
    max(step(abs(style.sub(beardS.add(a.manifest.beardBase))), 0.5).mul(step(0.5, beardS)), step(abs(style.sub(a.manifest.carryStyle)), 0.5).mul(carry)),
  );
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
    sp = sp.add(rotQ(q, pos).add(t).mul(w));
    sn = sn.add(rotQ(q, nrm).mul(w));
  }
  // Spring sway (close: from the CPU springs; the vertex weight is 0 at the root of a sash end, hem or lock).
  if (posed) sp = sp.add(iA.yzw.mul(kS.x));
  // iL.w = fade (0..2) + 2 x size step: the person's size 0.9 + step / 250 (step 7b2: stride +-4 %).
  const sizeStep = floor(iL.w.mul(0.5));
  const local: N = sp.mul(shown).mul(sizeStep.div(250).add(0.9));
  mat.positionNode = iP.xyz.add(rotQ(iQ, local));

  const vN = varying(vec4(normalize(rotQ(iQ, sn)), kA.x));
  const vE = varying(vec4(kA.yzw, iL.x));
  const vU = varying(vec4(attribute('uv', 'vec2'), iP.w, iL.z));
  const vR = varying(vec4(pos, iL.w.sub(sizeStep.mul(2))));
  const vW = varying(rotQ(iQ, local).add(iP.xyz));
  const vRN = varying(nrm);
  // Face (step 7b2): front planar through this body's eye centres, like tools/faceTextures.mjs placed the photo.
  const F = a.faceManifest;
  const eyesU = uniformArray(a.manifest.bodies.map((b) => new THREE.Vector3(b.eyes[0], b.eyes[1], b.eyes[2])), 'vec3');
  const eyeB = eyesU.element(int(body));
  const fk = float(F.eyeHalf).div(eyeB.x);
  const vF = varying(vec4(pos.x.mul(fk).add(0.5), eyeB.y.sub(pos.y).mul(fk).add(F.eyeV), body, smoothstep(0.1, 0.45, nrm.z).mul(step(eyeB.y.sub(0.2), pos.y))));

  // ---- surface
  const kind = vN.w;
  const ex = vE.xyz;
  const uv = vU.xy;
  const tribe = floor(vU.z), tint = fract(vU.z);
  const looks = vU.w;
  const looks16 = looks.sub(step(63.5, looks).mul(64));
  const neckMask = floor(looks16.div(4));
  const hairTone = looks16.sub(neckMask.mul(4));
  const isSkin = isKind(kind, K.skin), isEye = isKind(kind, K.eye), isTunic = isKind(kind, K.tunic), isLeg = isKind(kind, K.leggings);
  const isShoe = isKind(kind, K.shoe), isCord = isKind(kind, K.cord), isSash = isKind(kind, K.sash), isBone = isKind(kind, K.bone);
  const isTurq = isKind(kind, K.turquoise), isWood = isKind(kind, K.wood), isStone = isKind(kind, K.stone), isWrap = isKind(kind, K.wrap);
  const isPouch = isKind(kind, K.pouch), isHair = max(isKind(kind, K.hair), isKind(kind, K.beard)), isLogs = isKind(kind, K.logs);
  const hideish = max(max(isTunic, isLeg), max(max(isShoe, isWrap), isPouch));
  // Outfit (step 7b2, from the tunic tint): 0 pale buckskin, stitched hem; 1 smoked, fringed; 2 smoked, frayed, leg
  // wraps; 3 dark smoked, laced, leg wraps.
  const outfit = min(floor(tint.mul(4)), float(3));
  const wrapsOn = step(1.5, outfit);
  // Tile layers: skin 0, suede 1, cloth 2, fur 3, rope 4, smoked hide 5, wraps 6, trims 7. Hide pieces are the smoked
  // hide; leggings of outfits 2 and 3 the wraps.
  const layerF = isSkin.mul(0).add(hideish.mul(5)).add(isLeg.mul(wrapsOn)).add(isSash.mul(2)).add(isCord.mul(4)).add(isLogs.mul(1)).add(isWood.mul(1));
  const layer = int(layerF.add(0.5));
  // Skin and hide: projected from the rest pose (three axes, blended), so the base mesh's uv seams don't show.
  // Strips and tubes (sash, cords, wood, logs) have their own uv in metres.
  const isTri = max(isSkin, hideish);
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
  const skinTones = uniformArray(SKIN_TONES.map((h) => new THREE.Color(h)), 'color');
  const st = vE.w;
  const sti = min(floor(st), float(3));
  const skinCol = mix(skinTones.element(int(sti)), skinTones.element(int(sti.add(1))), st.sub(sti));
  const skinAvg = a.tiles.manifest.materials[0].avgLinear[1];
  let col: N = skinCol.mul(clamp(lum.div(skinAvg), 0.8, 1.2));
  const hairTones = uniformArray(HAIR_TONES.map((h) => new THREE.Color(h)), 'color');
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
  col = mix(col, vec3(0.42, 0.13, 0.04), stripes.mul(isSkin).mul(inFace).mul(0.85));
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
  const dyes = uniformArray(TRIBE_DYES.map((h) => new THREE.Color(h)), 'color');
  // The sash: plant-dyed, worn cloth (step 7b2: the dye a third greyer and darker; it read as bright new fabric).
  const dye = dyes.element(int(tribe));
  col = mix(col, mix(vec3(dot(dye, vec3(0.3, 0.59, 0.11))), dye, 0.7).mul(lum.mul(1.7).add(0.12)), isSash);
  col = mix(col, vec3(0.78, 0.72, 0.6), isBone);
  col = mix(col, vec3(0.12, 0.45, 0.42), isTurq);
  col = mix(col, tex.rgb.mul(vec3(0.85, 0.62, 0.45)), isWood);
  col = mix(col, vec3(0.15, 0.15, 0.16).mul(lum.add(0.6)), isStone);
  // Logs: bark, each log a little different.
  col = mix(col, tex.rgb.mul(vec3(0.62, 0.52, 0.42)).mul(ex.x.mul(0.12).add(0.85)), isLogs);
  // Hair: the card's own light and dark, in this person's hair colour; caps are opaque.
  const card = texture(a.cards, uv).depth(int(ex.x.add(0.5)));
  const cardLum = dot(card.rgb, vec3(0.2126, 0.7152, 0.0722));
  const cardAvg = uniformArray(a.cardManifest.cards.map((c) => 0.2126 * c.avgLinear[0] + 0.7152 * c.avgLinear[1] + 0.0722 * c.avgLinear[2]), 'float');
  col = mix(col, hairCol.mul(clamp(cardLum.div(cardAvg.element(int(ex.x.add(0.5)))), 0.3, 2.2)), isHair);
  // Beards: some skin shows through (a short beard is never a solid black patch).
  col = mix(col, mix(skinCol.mul(0.55), col, 0.7), isKind(kind, K.beard));
  let alpha: N = mix(float(1), max(card.a, ex.y), isHair);
  // Hairline and beard edge: caps carry an edge field (ex.z = 0.5 + metres inside); cut there, broken up like strands.
  // (Fine and short on beards: long jags there read as drips.)
  const strand = valueNoise2(uv.mul(vec2(90, 6))).sub(0.35).mul(mix(float(0.014), float(0.004), isKind(kind, K.beard)));
  alpha = alpha.mul(mix(float(1), max(step(ex.z, 0.001), step(strand.add(0.5), ex.z)), isHair));
  // Necklace pieces this person doesn't wear.
  alpha = alpha.mul(float(1).sub(isBone.mul(step(0.5, fract(neckMask.div(2)))))).mul(float(1).sub(isTurq.mul(step(1.5, neckMask))));
  // Ragged tunic hem: pointed tongues of different lengths round the leg (ex.y = height above the hem line).
  const ang = atan(vR.x, vR.z);
  // Above the belt (the top's neck and arm holes) only a light fray, from the field in ex.y as well.
  const topEdge = step(0.8, vR.y);
  const fray = valueNoise2(vec2(ang.mul(14), vR.y.mul(40))).mul(0.012);
  const tongue = mix(abs(fract(ang.mul(2.2)).sub(0.5)).mul(0.07).add(valueNoise2(vec2(ang.mul(9), 0.5)).mul(0.03)), fray, topEdge);
  alpha = alpha.mul(mix(float(1), step(tongue, ex.y), isTunic));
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
  const emissive = col.mul(uSunCol).mul(wrapK.mul(0.07).mul(isSkin).add(rim));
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

interface Person {
  id: number;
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
  private readonly standIns: THREE.InstancedMesh;
  private readonly rings: THREE.InstancedMesh;
  private readonly marker: THREE.Mesh;
  private readonly markerOpacity = uniform(0);
  private markerT = 9;
  private readonly people = new Map<number, Person>();
  private readonly animF: Float32Array;
  private readonly poseData: Float32Array;
  private readonly poseTex: THREE.DataTexture;
  private readonly clip: Record<string, KinManifest['clips'][number]>;
  private frameNo = 0;
  /** Foot IK and the other close-range layers (the viewer can turn them off). */
  ik = true;
  viewer: ViewerKin | null = null;
  readonly selected = new Set<number>();
  /** Stats for the overlay: people per level, draws, triangles, CPU ms. */
  stats = { posed: 0, close: 0, mid: 0, far: 0, standIns: 0, draws: 0, triangles: 0, animMs: 0 };
  private readonly v = new THREE.Vector3();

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
    const crowd = kinMaterial(a, anim, this.poseTex, false);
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
      sb.mesh.receiveShadow = false;
      this.shadowBatches.push(sb);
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
  }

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
      p.carrying = u.carrying;
      p.running = u.running;
      if (u.speaking && !p.speaking) p.turns++;
      p.group = u.group;
      p.speaking = u.speaking;
      p.listenTo = u.listenTo;
      p.seen = this.frameNo;
      p.dir.copy(p.p0).lerp(p.p1, alpha).normalize();
      const nh = this.v.copy(p.h0).lerp(p.h1, alpha);
      if (nh.lengthSq() < 1e-6) nh.copy(p.h1);
      nh.addScaledVector(p.dir, -nh.dot(p.dir)).normalize();
      const prevHead = p.head.clone();
      p.head.copy(nh);
      // Ground speed (m/s), smoothed; turn rate (rad/s).
      const sp = p.p1.distanceTo(p.p0) * R * 10;
      p.speed += (sp - p.speed) * Math.min(1, dt * 8);
      const turn = Math.atan2(prevHead.clone().cross(p.head).dot(p.dir), prevHead.dot(p.head)) / Math.max(1e-3, dt);
      p.turnRate += (turn - p.turnRate) * Math.min(1, dt * 6);
    }
    for (const [id, p] of this.people) if (p.seen !== this.frameNo && id >= 0) this.people.delete(id);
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
    const list = [...this.people.values()];
    for (const p of list) {
      p.groundM = this.ground(p.dir.x, p.dir.y, p.dir.z);
      p.feet.copy(p.dir).multiplyScalar(R + p.groundM);
      this.animate(p, dt);
    }
    // Nearest first: the closest MAX_POSED get the close treatment.
    const dist = new Map<Person, number>();
    for (const p of list) dist.set(p, p.feet.distanceTo(cam));
    list.sort((x, y) => (dist.get(x) as number) - (dist.get(y) as number));
    for (const row of this.batches) for (const b of row) b.n = 0;
    for (const b of this.shadowBatches) b.n = 0;
    let posedN = 0;
    const counts = { posed: 0, close: 0, mid: 0, far: 0, standIns: 0 };
    const sm = this.standIns.instanceMatrix.array as Float32Array;
    let nStand = 0;
    let nRing = 0;
    const ringM = this.rings.instanceMatrix.array as Float32Array;
    const col = new THREE.Color();
    // The close level's edge: 30 m, or nearer when more than MAX_CLOSE people are inside it (eased, so it doesn't pop).
    const crowdEdge = list.length > MAX_CLOSE ? (dist.get(list[MAX_CLOSE]) as number) / (1 + LOD_BAND) : Infinity;
    const want = Math.max(CLOSE_MIN_M, Math.min(KIN_LOD_DIST[0], crowdEdge));
    this.closeEdge = this.closeEdge < 0 ? want : this.closeEdge + (want - this.closeEdge) * Math.min(1, dt * 2);
    const lodDist = [this.closeEdge, KIN_LOD_DIST[1], KIN_LOD_DIST[2]];
    for (const p of list) {
      const d = dist.get(p) as number;
      // Level and cross-fade.
      let lod = 3;
      for (let k = 0; k < lodDist.length; k++) if (d < lodDist[k] * (1 + LOD_BAND)) {
        lod = k;
        break;
      }
      const forced = p.id === -1 && this.viewer && this.viewer.lod >= 0 ? this.viewer.lod : -1;
      const levels: [number, number, number][] = [];
      if (forced >= 0) levels.push([forced, 1, 0]);
      else {
        const edge = lodDist[Math.min(lod, 2)];
        if (lod < 3 && d > edge * (1 - LOD_BAND)) {
          const f = (d - edge * (1 - LOD_BAND)) / (2 * edge * LOD_BAND);
          levels.push([lod, 1 - f, 0], [lod + 1, 1 - f, 1]);
        } else levels.push([lod, 1, 0]);
      }
      const q = this.frameQuat(p);
      for (const [l, fade, other] of levels) {
        if (l === 3) {
          // Stand-in figure.
          if (nStand >= CAP) continue;
          const m = new THREE.Matrix4().compose(p.feet, q, new THREE.Vector3(1, p.look.man ? 1 : 0.94, 1));
          m.toArray(sm, nStand * 16);
          // Mostly the hide's brown (a person's main colour from afar), with a touch of the tribe's dye.
          this.standIns.setColorAt(nStand, col.set(TRIBE_DYES[p.tribe]).lerp(STANDIN_HIDE, 0.65));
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
          this.pose(p, row, p.id === -1 ? (this.viewer?.ik ?? true) : this.ik, list);
          iA = [row, p.spring.x, p.spring.y, p.spring.z];
          counts.posed++;
        } else {
          iA = [p.rowA, p.rowB, p.blend, 0];
          if (l === 0) counts.close++;
          else if (l === 1) counts.mid++;
          else counts.far++;
        }
        this.write(b, p, q, iA, fade + other);
      }
      // Shadows: everyone from the far mesh (stand-ins cast their own).
      if (lod < 3 || forced >= 0) {
        const sb = this.shadowBatches[p.look.body];
        if (sb.n < CAP) this.write(sb, p, q, [p.rowA, p.rowB, p.blend, 0], 1);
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
    this.rings.count = nRing;
    this.rings.instanceMatrix.needsUpdate = true;
    if (this.rings.instanceColor) this.rings.instanceColor.needsUpdate = true;
    if (posedN) {
      this.poseTex.needsUpdate = true;
    }
    let draws = 0, tris = 0;
    if (this.warmFrames > 0) {
      // The first frames draw every batch (and a stand-in and a ring) once, with one instance at the planet's centre,
      // out of sight: WebGPU builds each pipeline (main view, shadows, AO depth) while the game loads, not with a
      // ~250 ms hitch the first time a level or the stand-ins come into view.
      this.warmFrames--;
      for (const b of [...this.shadowBatches, ...this.batches.flat()])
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
    }
    for (const b of this.shadowBatches) this.finish(b);
    for (const row of this.batches)
      for (const b of row) {
        this.finish(b);
        if (b.n) {
          draws++;
          tris += b.n * b.triangles;
        }
      }
    if (nStand) draws++;
    this.stats = { ...counts, draws, triangles: tris, animMs: performance.now() - t0 };
  }

  private newPerson(id: number, look: KinLook, tribe: number, d: THREE.Vector3, h: THREE.Vector3): Person {
    return {
      id, look, tribe, p0: d.clone(), p1: d.clone(), h0: h.clone(), h1: h.clone(), dir: d.clone(), head: h.clone(), feet: new THREE.Vector3(),
      groundM: 0, speed: 0, turnRate: 0, carrying: false, running: false, runW: 0, group: 0, speaking: false, listenTo: 0,
      standName: ['idle-a', 'idle-b', 'idle-c'][look.idle], prevName: '', swapT: 9, turns: look.manner, lookAt: 0, lookT: 0,
      nodT: -1 - look.nod * 3, laughT: -8 - look.idlePhase * 20, phase: 0, idleT: look.idlePhase * 10, mode: 'idle', modeT: 0, turnSign: 1,
      rowA: 0, rowB: 0, blend: 0, spring: new THREE.Vector3(), springV: new THREE.Vector3(), gaze: new THREE.Vector2(), lean: 0, lastTick: -1, seen: 0,
    };
  }

  /** Local frame (x right, y up, z forward) to world. */
  private frameQuat(p: Person): THREE.Quaternion {
    const z = p.head, y = p.dir;
    const x = new THREE.Vector3().crossVectors(y, z).normalize();
    const m = new THREE.Matrix4().makeBasis(x, y, z);
    return new THREE.Quaternion().setFromRotationMatrix(m);
  }

  /** Row (with the fraction to the next row) of a clip at time t (s); loops wrap, others hold their last frame. */
  private row(name: string, t: number, carry: boolean): number {
    const c = this.clip[name];
    const f = t * this.manifest.fps;
    const fr = c.loop ? ((f % c.frames) + c.frames) % c.frames : Math.min(c.frames - 1.001, Math.max(0, f));
    return c.start + fr + (carry ? this.manifest.framesPerBody / 2 : 0);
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
    const cycle = (W.frames / this.manifest.fps) * (1 - wRun) + (Rn.frames / this.manifest.fps) * wRun;
    // Each body's own stride: the same cycle covers more ground on longer legs.
    const natural = (W.speeds[p.look.body] * (1 - wRun) + Rn.speeds[p.look.body] * wRun) * p.look.stride;
    const viewerClip = p.id === -1 && this.viewer ? this.viewer.clip : 'auto';
    p.modeT += dt;
    p.idleT += dt;
    // Talk layers' clocks: nods (speakers now and then, listeners more often), a laugh among listeners now and then.
    if (p.group && p.mode === 'idle') {
      p.nodT += dt;
      if (p.nodT > 0.6) p.nodT = -((p.speaking ? 2.2 : 1.4) + Math.random() * (p.speaking ? 3 : 2.5) * (0.6 + p.look.nod));
      p.laughT += dt;
      if (p.laughT > 1.4 || (p.speaking && p.laughT > 0)) p.laughT = -(10 + Math.random() * 25);
      p.lookT -= dt;
    } else {
      p.nodT = Math.min(p.nodT, -0.5);
      p.laughT = Math.min(p.laughT, -3);
    }
    const c = p.carrying;
    if (viewerClip !== 'auto') {
      // The viewer holds one clip (gait clips play at the slider's speed).
      const clip = this.clip[viewerClip];
      const cs = clip.speeds[p.look.body];
      if (cs > 0) p.phase = (p.phase + (dt * Math.max(0.05, v / cs)) / (clip.frames / this.manifest.fps)) % 1;
      const t = cs > 0 ? p.phase * (clip.frames / this.manifest.fps) : p.idleT % ((clip.frames + 6) / this.manifest.fps);
      p.rowA = p.rowB = this.row(viewerClip, t, c);
      p.blend = 0;
      return;
    }
    if (v > 0.05) p.phase = (p.phase + (dt * (v / natural)) / cycle) % 1;
    // Stopping: a settle step (the cycle runs on, slowing, to the next foot-down while the gait fades out).
    else if (p.mode === 'stop') p.phase = (p.phase + (dt * Math.max(0, 1 - p.modeT / 0.45)) / cycle) % 1;
    const walkRow = this.row('walk', p.phase * (W.frames / this.manifest.fps), c);
    const runRow = this.row('run', p.phase * (Rn.frames / this.manifest.fps), c);
    // Setting off and stopping blend one gait row with the standing one: whichever gait leads.
    const gaitA = wRun > 0.5 ? runRow : walkRow;
    const set = (m: Person['mode']): void => {
      p.mode = m;
      p.modeT = 0;
    };
    // Standing: talking (the speaker's clip changes with each turn), listening, or idle; a change fades over 0.6 s.
    const want = p.group
      ? p.speaking
        ? ['talk-a', 'talk-b', 'talk-c'][p.turns % 3]
        : ['listen-a', 'listen-b', 'listen-c'][(p.look.manner + p.group) % 3]
      : ['idle-a', 'idle-b', 'idle-c'][p.look.idle];
    p.swapT += dt;
    if (want !== p.standName) {
      p.prevName = p.swapT < 0.6 ? p.prevName : p.standName;
      p.standName = want;
      p.swapT = 0;
    }
    const idleName = p.standName;
    switch (p.mode) {
      case 'idle':
        if (v > 0.35) set('start');
        else if (Math.abs(p.turnRate) > 1.2) {
          set('turn');
          p.turnSign = p.turnRate > 0 ? 1 : -1;
        }
        break;
      case 'start':
        if (p.modeT > 0.35) set('move');
        else if (v < 0.15) set('idle');
        break;
      case 'move':
        if (v < 0.3) set('stop');
        break;
      case 'stop':
        if (v > 0.6) set('move');
        else if (p.modeT > 0.45) set('idle');
        break;
      case 'turn':
        if (v > 0.35) set('start');
        else if (Math.abs(p.turnRate) < 0.5 && p.modeT > 0.4) set('idle');
        break;
    }
    const idleRow = this.row(idleName, p.idleT, c);
    if (p.mode === 'idle') {
      if (p.swapT < 0.6 && p.prevName) {
        p.rowA = this.row(p.prevName, p.idleT, c);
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
      p.rowA = walkRow;
      p.rowB = runRow;
      p.blend = wRun;
    } else if (p.mode === 'stop') {
      // Coming to a halt: the gait eases into idle.
      p.rowA = gaitA;
      p.rowB = idleRow;
      p.blend = smooth(0, 0.4, p.modeT);
    } else {
      p.rowA = idleRow;
      p.rowB = this.row(p.turnSign > 0 ? 'turn-left' : 'turn-right', p.modeT, c);
      p.blend = smooth(0, 0.25, p.modeT) * (1 - smooth(0.2, 0.5, p.modeT - 0.6));
    }
  }

  /** Samples a bone (turn, shift) of a body at a row with its fraction, like the shader. */
  private sampleBone(body: number, row: number, bone: number): [Q4, V3] {
    const F = this.manifest.framesPerBody;
    const r0 = Math.floor(row), f = row - r0;
    const at = (r: number): number => ((body * F + r) * BONES + bone) * 8;
    const A = this.animF;
    const a = at(r0), b = at(Math.min(F - 1, r0 + 1));
    const q = nlerp([A[a], A[a + 1], A[a + 2], A[a + 3]], [A[b], A[b + 1], A[b + 2], A[b + 3]], f);
    const t: V3 = [A[a + 4] + (A[b + 4] - A[a + 4]) * f, A[a + 5] + (A[b + 5] - A[a + 5]) * f, A[a + 6] + (A[b + 6] - A[a + 6]) * f];
    return [q, t];
  }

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
    const rot: Q4[] = [], pos: V3[] = [];
    for (let b = 0; b < BONES; b++) {
      const [qa, ta] = this.sampleBone(p.look.body, p.rowA, b);
      const [qb, tb] = this.sampleBone(p.look.body, p.rowB, b);
      const q = nlerp(qa, qb, p.blend);
      const t: V3 = [ta[0] + (tb[0] - ta[0]) * p.blend, ta[1] + (tb[1] - ta[1]) * p.blend, ta[2] + (tb[2] - ta[2]) * p.blend];
      rot.push(q);
      const h = qrot(q, body.head[b]);
      pos.push([h[0] + t[0], h[1] + t[1], h[2] + t[2]]);
    }
    const B = Object.fromEntries(m.bones.map((b, i) => [b.name, i]));
    const children: number[][] = m.bones.map(() => []);
    m.bones.forEach((b, i) => b.parent >= 0 && children[b.parent].push(i));
    const subtree = (b: number): number[] => [b, ...children[b].flatMap(subtree)];
    const turnAbout = (bones: number[], d: Q4, pivot: readonly number[]): void => {
      for (const b of bones) {
        rot[b] = qnorm(qmul(d, rot[b]));
        const r = qrot(d, [pos[b][0] - pivot[0], pos[b][1] - pivot[1], pos[b][2] - pivot[2]]);
        pos[b] = [pivot[0] + r[0], pivot[1] + r[1], pivot[2] + r[2]];
      }
    };
    if (ik) {
      // Step 7b2, each person's own manner. Older people stoop a little (the chest forward, the head kept level).
      if (p.look.stoop > 0) {
        turnAbout(subtree(B.spine03), axisAngle([1, 0, 0], p.look.stoop), pos[B.spine03]);
        turnAbout(subtree(B.neck02), axisAngle([1, 0, 0], -p.look.stoop * 0.7), pos[B.neck02]);
      }
      // Arm swing while walking or jogging, more or less than the clip's (0.85..1.15): about the shoulder, fore and aft.
      const gaitW = p.mode === 'idle' || p.mode === 'turn' ? 0 : smooth(0.3, 1, p.speed);
      if (gaitW > 0 && p.look.swing !== 1)
        for (const sd of ['L', 'R']) {
          const sh = B[`upperarm01.${sd}`], el = B[`lowerarm01.${sd}`];
          const d = [pos[el][0] - pos[sh][0], pos[el][1] - pos[sh][1], pos[el][2] - pos[sh][2]];
          const ang = Math.atan2(d[2], -d[1]);
          turnAbout(subtree(sh), axisAngle([1, 0, 0], -(p.look.swing - 1) * ang * gaitW), pos[sh]);
        }
      // Talking: a listener's weight shifts slowly from foot to foot; a laugh lifts the shoulders and bobs the head.
      if (p.group && p.mode === 'idle' && !p.speaking)
        turnAbout(subtree(B.root), axisAngle([0, 0, 1], 0.018 * Math.sin((p.idleT / 7.5) * TAU + p.look.idlePhase * TAU)), [0, 0, 0]);
      if (p.laughT >= 0) {
        const env = Math.sin((Math.PI * p.laughT) / 1.4);
        const bob = env * (0.5 + 0.5 * Math.sin(p.laughT * TAU * 4.5));
        for (const sd of ['L', 'R']) for (const b of subtree(B[`clavicle.${sd}`])) pos[b][1] += 0.022 * bob;
        turnAbout(subtree(B.neck02), axisAngle([1, 0, 0], -0.12 * env + 0.05 * bob), pos[B.neck02]);
      }
      // Lean into the turn.
      const leanT = Math.max(-0.14, Math.min(0.14, -p.turnRate * p.speed * 0.035));
      p.lean += (leanT - p.lean) * 0.15;
      turnAbout(subtree(B.root), axisAngle([0, 0, 1], p.lean), [0, 0, 0]);
      // Foot IK.
      const q = this.frameQuat(p);
      const toWorld = (v: readonly number[]): THREE.Vector3 => new THREE.Vector3(v[0], v[1], v[2]).applyQuaternion(q).add(p.feet);
      const groundAt = (v: readonly number[]): number => {
        const w = toWorld(v).normalize();
        return this.ground(w.x, w.y, w.z) - p.groundM;
      };
      const sides = ['L', 'R'].map((s) => {
        const foot = B[`foot.${s}`], toe = B[`toe.${s}`];
        const dy = Math.max(-0.45, Math.min(0.45, (groundAt(pos[foot]) + groundAt(pos[toe])) / 2));
        return { s, foot, toe, dy };
      });
      const drop = Math.min(0, ...sides.map((x) => x.dy));
      // Lower the whole body (the legs then reach down).
      if (drop < 0) for (let b = 0; b < BONES; b++) pos[b][1] += drop;
      for (const { s, foot, toe, dy } of sides) {
        const hip = B[`upperleg01.${s}`], knee = B[`lowerleg01.${s}`];
        const H = pos[hip], K = pos[knee], A = pos[foot];
        const T: V3 = [A[0], A[1] + dy - drop, A[2]];
        const a = Math.hypot(K[0] - H[0], K[1] - H[1], K[2] - H[2]);
        const bl = Math.hypot(A[0] - K[0], A[1] - K[1], A[2] - K[2]);
        const HT: V3 = [T[0] - H[0], T[1] - H[1], T[2] - H[2]];
        const d = Math.min(a + bl - 1e-4, Math.max(Math.abs(a - bl) + 1e-4, Math.hypot(...HT)));
        const ax: V3 = [HT[0] / Math.hypot(...HT), HT[1] / Math.hypot(...HT), HT[2] / Math.hypot(...HT)];
        // Keep the knee's bend plane: the knee's offset from the hip-ankle line.
        const HK: V3 = [K[0] - H[0], K[1] - H[1], K[2] - H[2]];
        const along = HK[0] * ax[0] + HK[1] * ax[1] + HK[2] * ax[2];
        let side: V3 = [HK[0] - ax[0] * along, HK[1] - ax[1] * along, HK[2] - ax[2] * along];
        const sl = Math.hypot(...side);
        side = sl > 1e-5 ? [side[0] / sl, side[1] / sl, side[2] / sl] : [0, 0, 1];
        const cosA = (a * a + d * d - bl * bl) / (2 * a * d);
        const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
        const Kn: V3 = [H[0] + ax[0] * a * cosA + side[0] * a * sinA, H[1] + ax[1] * a * cosA + side[1] * a * sinA, H[2] + ax[2] * a * cosA + side[2] * a * sinA];
        const footRot = rot[foot], toeRot = rot[toe];
        turnAbout(subtree(hip), fromTo(HK, [Kn[0] - H[0], Kn[1] - H[1], Kn[2] - H[2]]), H);
        const A2 = pos[foot];
        turnAbout(subtree(knee), fromTo([A2[0] - Kn[0], A2[1] - Kn[1], A2[2] - Kn[2]], [H[0] + ax[0] * d - Kn[0], H[1] + ax[1] * d - Kn[1], H[2] + ax[2] * d - Kn[2]]), Kn);
        // Feet keep their own turn, tilted to the slope under them while near the ground.
        const planted = smooth(0.18, 0.06, pos[foot][1] - (body.head[foot][1] + dy));
        const ahead: V3 = [pos[foot][0], pos[foot][1], pos[foot][2] + 0.15];
        const side2: V3 = [pos[foot][0] + 0.15, pos[foot][1], pos[foot][2]];
        const gz = (groundAt(ahead) - groundAt(pos[foot])) / 0.15, gx = (groundAt(side2) - groundAt(pos[foot])) / 0.15;
        const tilt = fromTo([0, 1, 0], [-gx * planted, 1, -gz * planted]);
        rot[foot] = qnorm(qmul(tilt, footRot));
        rot[toe] = qnorm(qmul(tilt, toeRot));
        const off = qrot(rot[foot], [body.head[toe][0] - body.head[foot][0], body.head[toe][1] - body.head[foot][1], body.head[toe][2] - body.head[foot][2]]);
        pos[toe] = [pos[foot][0] + off[0], pos[foot][1] + off[1], pos[foot][2] + off[2]];
      }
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
      const look = qmul(axisAngle([0, 1, 0], p.gaze.x), axisAngle([1, 0, 0], -p.gaze.y + nod));
      const part = (k: number): Q4 => nlerp([0, 0, 0, 1], look, k);
      turnAbout(subtree(B.neck02), part(0.4), pos[B.neck02]);
      turnAbout([B.head], part(0.6), pos[B.head]);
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

  private write(b: Batch, p: Person, q: THREE.Quaternion, iA: number[], fade: number): void {
    const A = b.inst.array as Float32Array;
    const L = p.look;
    const hairPack = L.hair + 16 * L.beard + 64 * L.body;
    const looks = Math.min(3.999, L.hairTone) + 4 * L.neck + (p.carrying ? 64 : 0);
    A.set([
      p.feet.x, p.feet.y, p.feet.z, p.tribe + Math.min(0.999, L.tint),
      q.x, q.y, q.z, q.w,
      iA[0], iA[1], iA[2], iA[3],
      L.skin, hairPack, looks, Math.min(1.999, fade) + 2 * Math.round((L.stride - 0.9) * 250),
    ], b.n * INST_STRIDE);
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

  /** Screen positions of everyone (for box selection), and world feet. */
  screenPositions(camera: THREE.Camera, w: number, h: number): { id: number; x: number; y: number; feet: number[] }[] {
    const out: { id: number; x: number; y: number; feet: number[] }[] = [];
    const v = new THREE.Vector3();
    for (const p of this.people.values()) {
      if (p.id < 0) continue;
      v.copy(p.dir).multiplyScalar(R + p.groundM + 0.9).project(camera);
      if (v.z > 1) continue;
      out.push({ id: p.id, x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, feet: p.feet.toArray() });
    }
    return out;
  }

  /** Tools: one person's drawn feet position (world) and heading. */
  personAt(id: number): { feet: number[]; head: number[]; dir: number[]; speed: number; mode: string } | null {
    const p = this.people.get(id);
    return p ? { feet: p.feet.toArray(), head: p.head.toArray(), dir: p.dir.toArray(), speed: p.speed, mode: p.mode } : null;
  }
}
