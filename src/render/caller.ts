import * as shared from './sharedUniforms';
import * as THREE from 'three/webgpu';
import { getFile } from './getFile';
import { lookColour, lookNum, SPELL_LOOKS } from './spellLooks';
import { steppingVeil, type Stepping } from './stepFx';
import { farBoost } from './farFx';
import * as tsl from 'three/tsl';
import { loadTerrainTextures, type TerrainTextures } from './terrainTextures';
import { SHADOW_LAYER, TRIBE_DYES } from './buildings';
import { FIRE_SHADOW_LAYER, type FireSource } from './fireLight';
import { R } from './terrainMath';
import { applyLayers, applyLook, blendPose, halfToFloat, skeleton, type KinAnim, type Q4, type Skeleton, type V3 } from './kinPose';
import { mixPoses } from './kinRagdoll';
import type { KinAssets } from './kin';
import { ALIVE, DEAD, DO_PRAY, DOWN, DROWNED, FLYING, ORDER_ACT, ORDER_ATTACK, type Unit } from '../sim/units';
import { SPHERE_UNITS } from '../sim/cube';
import { SPELL_BOLT, SPELL_BRIDGE, SPELL_HUNGER, SPELL_SICK, SPELL_CALL, SPELL_EMBERS, SPELL_FEVER, SPELL_GATHER, SPELL_HOST, SPELL_STEP, SPELL_LEVEL, SPELL_MOUNTAIN, SPELL_QUAKE, SPELL_DRAKE, SPELL_SPEAR, SPELL_SWARM, SPELL_TRANCE, SPELL_VEIL, SPELL_WARD, SPELL_WIND } from '../sim/spells';
import { WAR_BEATS } from './warRun';
import { SPIRIT_SCALE, SPIRIT_TOP, type PeopleItem, type PeopleView } from './people';
import { hipDrop, newLean, onFeet, SLOPE_MAX, stepLean, type Lean } from './stride';
import { lookTurn } from './rest';
import { AURA_LIGHT, SpiritAura } from './spiritAura';
import { GAITS, clipSeconds, frameAt, spiritClip, type PeopleClip } from './peopleClips';
import { drawFall, poseOf, startFall, stepFall, type Fall, type FallWhy } from './fall';
import { seedU } from './kinLook';
import { fightClip, newCallerFight, stepClocks, stepRoom, strikeBone, struckStaff, swingStaff, type CallerFight, type Fighter, type Fighters } from './callerFight';
import type { SpiritStaffs } from './staff';

/** 14e: she walks at the one unit speed (3.3 m/s); her walk plays at most this fast (x its natural pace) so it stays a
 *  stately stride rather than a frantic shuffle; the rest is a glide. */
const CALLER_MAX_RATE = 1.7;

// Step 7d: the Spiritcaller (one per tribe). Always full detail when on screen (a simplified far mesh at planet zoom),
// posed on the CPU each frame from her baked clips (tools/caller.mjs) with foot IK, look-at, cloth sway and the casting
// lift, skinned in the vertex shader like the close Kin. Her spirit light: real point lights (a fixed four, so no
// shader ever recompiles when one turns on), the crystal's and mask inlays' glow, and particles (motes, mist, smoke,
// embers, the appear burst, a bloom flash at a big release).

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const {
  abs, attribute, clamp, dot, float, floor, Fn, fract, int, ivec2, cameraPosition, max, min, mix, normalize, sin, smoothstep, step, texture,
  textureLoad, transformNormalToView, uniform, varying, vec2, vec3, vec4, length, positionWorld, uv: uvNode, instanceColor,
} = tsl as any;
const { fixedArray } = shared as any;

export interface CallerManifest {
  floatsPerVertex: number;
  kinds: Record<string, number>;
  masks: string[];
  /** Per mask: eye angle (rad), height, radii (angle, height); the mask uv is (angle x 0.12, height). */
  maskEyes: number[][];
  bones: { name: string; parent: number }[];
  fps: number;
  framesPerBody: number;
  clips: { name: string; kind: string; loop: boolean; frames: number; rows: number; speed: number; start: number; cue: number | null }[];
  height: number;
  head: number[][];
  staff: { crystal: number[]; top: number[]; foot: number[]; bone: number };
  eyes: number[];
  lods: { vOff: number; vCount: number; iOff: number; iCount: number }[];
  layout: Record<string, { offset: number; bytes: number }>;
}

export interface CallerAssets {
  manifest: CallerManifest;
  vertices: Float32Array;
  bones: Uint8Array;
  indices: Uint32Array;
  anim: Float32Array;
  tiles: TerrainTextures;
  kit: TerrainTextures;
  cards: THREE.Texture;
}

export async function loadCaller(renderer: THREE.WebGPURenderer, kin: KinAssets, software: boolean): Promise<CallerAssets> {
  const base = import.meta.env.BASE_URL;
  const [manifest, bin, kit] = await Promise.all([
    getFile(`${base}units/caller.json`).then((r) => r.json() as Promise<CallerManifest>),
    getFile(`${base}units/caller.bin`).then((r) => r.arrayBuffer()),
    loadTerrainTextures(renderer, software, 'kit'),
  ]);
  const L = manifest.layout;
  const half = new Uint16Array(bin, L.anim.offset, L.anim.bytes / 2);
  const anim = new Float32Array(half.length);
  for (let i = 0; i < half.length; i++) anim[i] = halfToFloat(half[i]);
  return {
    manifest,
    vertices: new Float32Array(bin, L.vertices.offset, L.vertices.bytes / 4),
    bones: new Uint8Array(bin, L.bones.offset, L.bones.bytes),
    indices: new Uint32Array(bin, L.indices.offset, L.indices.bytes / 4),
    anim, tiles: kin.tiles, kit, cards: kin.cards,
  };
}

const NB = 38;
const TEX_W = NB * 2;
/** Pose rows: callers, the viewer's, and a rest pose (the turntable masks). */
const MAX_C = 8;
const REST_ROW = MAX_C - 1;
const V_STRIDE = 22;
const INST_STRIDE = 20;
const INST = ['iP', 'iQ', 'iD', 'iS', 'iM'] as const;
/** Beyond this, the far mesh (planet zoom). */
export const CALLER_FAR_M = 160;
/** Two: every lit pixel pays for each light (even dark), about 0.4 ms each at close zoom. */
export const MAX_LIGHTS = 2;
const SPIRIT = new THREE.Color(0.2, 1.0, 0.86);
const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const qrotTS = (q: N, v: N): N => {
  const t = q.xyz.cross(v).mul(2);
  return v.add(t.mul(q.w)).add(q.xyz.cross(t));
};

function valueNoise2(p: N): N {
  const i = floor(p), f = fract(p);
  const h = (o: N): N => fract(sin(dot(i.add(o), vec2(127.1, 311.7))).mul(43758.5453));
  const u = f.mul(f).mul(f.mul(-2).add(3));
  return mix(mix(h(vec2(0, 0)), h(vec2(1, 0)), u.x), mix(h(vec2(0, 1)), h(vec2(1, 1)), u.x), u.y);
}

function callerMaterial(a: CallerAssets, pose: THREE.Texture, uTime: N): THREE.MeshStandardNodeMaterial {
  const K = a.manifest.kinds;
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0 });
  mat.userData.nightRim = 1; // step 21
  const iP = attribute('iP', 'vec4'), iQ = attribute('iQ', 'vec4'), iD = attribute('iD', 'vec4'), iS = attribute('iS', 'vec4'), iM = attribute('iM', 'vec4');
  const pos = attribute('position', 'vec3'), nrm = attribute('normal', 'vec3');
  const kA = attribute('kA', 'vec4'), kS = attribute('kS', 'vec2');
  const bI = attribute('bI', 'vec4'), bW = attribute('bW', 'vec4');
  const tribe = iD.x;
  const style = kS.y;
  // Only this tribe's mask; the turntable (iM.x = 1) shows the mask alone.
  const isMaskV = step(0.5, style);
  const shown = max(step(style, 0.5).mul(float(1).sub(iM.x)), step(abs(style.sub(tribe.add(1))), 0.5));
  const row = int(iP.w);
  let sp: N = vec3(0), sn: N = vec3(0);
  // The cloak's lift when casting: the hem pushed outward from her axis (rest space) and up a little.
  const springW = kS.x;
  const isFur = step(abs(kA.x.sub(K.fur)), 0.5);
  const radial = normalize(vec3(pos.x, 0, pos.z).add(vec3(0, 0, -0.0001)));
  const lifted = pos.add(radial.mul(iS.w.mul(springW).mul(isFur).mul(0.22))).add(vec3(0, iS.w.mul(springW).mul(isFur).mul(0.1), 0));
  for (const c of ['x', 'y', 'z', 'w'] as const) {
    const x = int(bI[c]).mul(2);
    const q = textureLoad(pose, ivec2(x, row)), t = textureLoad(pose, ivec2(x.add(1), row)).xyz;
    const w = bW[c];
    sp = sp.add(qrotTS(q, lifted).add(t).mul(w));
    sn = sn.add(qrotTS(q, nrm).mul(w));
  }
  // Sway (springs: the body's lag and the wind), model space.
  const wind = sin(uTime.mul(1.7).add(pos.y.mul(3)).add(iS.x.mul(0))).mul(0.012).add(sin(uTime.mul(2.9).add(pos.x.mul(7))).mul(0.006));
  sp = sp.add(iS.xyz.add(vec3(wind, 0, wind.mul(0.6))).mul(springW));
  const local: N = sp.mul(shown);
  mat.positionNode = iP.xyz.add(qrotTS(iQ, local));
  const vN = varying(vec4(normalize(qrotTS(iQ, sn)), kA.x));
  const vE = varying(vec4(kA.yzw, tribe));
  const vR = varying(vec4(pos, iD.y));
  const vG = varying(vec4(iD.z, iD.w, isMaskV, 0));

  const kind = vN.w;
  const ex = vE.xyz;
  const uv = attribute('uv', 'vec2');
  const isK = (n: number): N => step(abs(kind.sub(n)), 0.5);
  const isSkin = isK(K.skin), isFurF = isK(K.fur), isHide = isK(K.hide), isWoven = isK(K.woven), isCord = isK(K.cord), isWrap = isK(K.wrap);
  const isBone = isK(K.bone), isTurq = isK(K.turq), isDrift = isK(K.drift), isMask = isK(K.mask), isCrys = isK(K.crystal), isFeather = isK(K.feather);
  const isHair = isK(K.hair), isHorn = isK(K.horn), isDark = isK(K.dark), isSnake = isK(K.snake);
  const tr = vE.w;
  const dyes = fixedArray(TRIBE_DYES.map((h) => new THREE.Color(h)), 'color');
  const dye = dyes.element(int(tr));
  // Triplanar from the rest pose (the clothes have no seams to hide), per material scale.
  const rp = vR.xyz;
  const tri = (tex: THREE.Texture, layer: number | N, scale: number): N => {
    const n = abs(normalize(attribute('normal', 'vec3')));
    const w0 = n.pow(vec3(4));
    const w = w0.div(w0.x.add(w0.y).add(w0.z));
    const p = rp.div(scale);
    return texture(tex, p.zy).depth(layer).mul(w.x).add(texture(tex, p.xz).depth(layer).mul(w.y)).add(texture(tex, p.xy).depth(layer).mul(w.z));
  };
  const lum = (c: N): N => dot(c, vec3(0.2126, 0.7152, 0.0722));
  const U = a.tiles, KT = a.kit;
  const furT = texture(U.colour, vec2(uv.x.mul(2.5), uv.y.div(0.4))).depth(3);
  const hideT = tri(U.colour, 5, 0.6), suedeT = tri(U.colour, 1, 0.7);
  const clothT = texture(U.colour, vec2(uv.x.div(0.18).mul(1.0), uv.y.div(0.18))).depth(2);
  const trimT = texture(U.colour, vec2(uv.x.mul(1.6), fract(ex.x.div(0.24).add(0.25)).mul(0.25).add(0.25))).depth(7);
  const ropeT = texture(U.colour, uv.mul(vec2(1, 1).div(0.05))).depth(4);
  const wrapT = tri(U.colour, 6, 0.3);
  const skinT = tri(U.colour, 0, 0.2);
  const carvedT = tri(KT.colour, 6, 0.35);
  const woodT = texture(KT.colour, vec2(uv.x.mul(4), uv.y.mul(1.5))).depth(4);
  const card = texture(a.cards, uv).depth(int(ex.x.add(0.5)));

  let col: N = vec3(0.5);
  // Skin (forearms and hands): a warm brown, with white clay bands painted round the forearms.
  const skinCol = vec3(0.32, 0.18, 0.1).mul(clamp(lum(skinT.rgb).div(0.36), 0.8, 1.2));
  const bands = smoothstep(0.35, 0.45, abs(fract(rp.y.mul(28)).sub(0.5))).mul(step(0.98, rp.y)).mul(step(rp.y, 1.12));
  col = mix(col, mix(skinCol, vec3(0.55, 0.5, 0.44), bands.mul(0.7)), isSkin);
  // Fur: brown, shaggy; a tribe-dyed trim near the cloak's front edges and hem (ex.x = distance to the edge).
  const furCol = furT.rgb.mul(mix(vec3(1.05, 0.95, 0.85), vec3(0.75, 0.68, 0.6), ex.y)).mul(1.15);
  const trim = smoothstep(0.02, 0.03, ex.x).mul(smoothstep(0.075, 0.065, ex.x)).mul(step(ex.x, 0.9)).mul(step(0.12, vR.y.mul(0).add(rp.y)));
  col = mix(col, mix(furCol, mix(vec3(lum(dye)), dye, 0.75).mul(lum(furT.rgb).mul(2.2).add(0.1)), trim.mul(0.85)), isFurF);
  // Hide: smoked hide to pale suede by layer tone; darker towards the hem.
  const hideCol = mix(suedeT.rgb.mul(vec3(0.62, 0.48, 0.34)), hideT.rgb.mul(1.3), ex.y).mul(mix(float(0.75), float(1), smoothstep(0, 0.25, ex.x)));
  col = mix(col, hideCol, isHide);
  // Woven: plant-fibre cloth in the tribe's dye with pale patterned bands (dress band, back panel, sash).
  const dyed = mix(vec3(lum(dye)), dye, 0.75).mul(lum(clothT.rgb).mul(1.6).add(0.12));
  const pattern = mix(dyed, trimT.rgb.mul(mix(vec3(1), dye.mul(1.6), 0.5)).mul(1.2), step(0.5, ex.z).mul(step(0.5, fract(rp.y.mul(9)))));
  const panelPat = step(1.9, ex.y).mul(step(abs(fract(uv.x.mul(9).add(abs(fract(rp.y.mul(7)).sub(0.5)))).sub(0.5)), 0.12));
  const wovenCol = mix(mix(pattern, clothT.rgb.mul(vec3(0.95, 0.85, 0.7)), step(abs(ex.y.sub(1)), 0.01).mul(0)), vec3(0.8, 0.7, 0.55).mul(lum(clothT.rgb).add(0.3)), panelPat.mul(0.8));
  col = mix(col, wovenCol, isWoven);
  col = mix(col, ropeT.rgb.mul(vec3(0.8, 0.7, 0.58)), isCord);
  col = mix(col, wrapT.rgb.mul(1.1), isWrap);
  col = mix(col, vec3(0.78, 0.72, 0.6).mul(valueNoise2(rp.xy.mul(80)).mul(0.25).add(0.8)), isBone);
  col = mix(col, vec3(0.06, 0.42, 0.38), isTurq);
  // Driftwood: silver-grey, sun-bleached.
  const dw = lum(woodT.rgb);
  col = mix(col, vec3(dw).mul(vec3(1.0, 0.86, 0.68)).mul(1.15).add(0.02), isDrift);
  // The masks: carved wood per mask, its painted lines in the tribe dye, the back raw and darker.
  const maskBase = fixedArray([new THREE.Color(0.2, 0.11, 0.07), new THREE.Color(0.72, 0.68, 0.6), new THREE.Color(0.17, 0.2, 0.11), new THREE.Color(0.5, 0.4, 0.27)], 'color');
  const mBase = maskBase.element(int(ex.y.add(0.5)));
  const carved = vec3(lum(carvedT.rgb).mul(1.4).add(0.45));
  // Serpent scales: a staggered round-scale pattern on the face and the snake.
  const sc = rp.xy.mul(vec2(70, 90));
  const scRow = floor(sc.y);
  const scale = smoothstep(0.25, 0.5, length(fract(vec2(sc.x.add(scRow.mul(0.5)), sc.y)).sub(0.5)));
  const isSerp = step(abs(ex.y.sub(2)), 0.1).mul(isMask);
  let maskCol: N = mBase.mul(carved).mul(mix(float(1), scale.mul(0.45).add(0.65), isSerp));
  const paintCol = mix(dye, vec3(lum(dye)), 0.15).mul(0.85);
  maskCol = mix(maskCol, paintCol, smoothstep(0.35, 0.6, ex.x).mul(step(ex.z, 0.5)));
  maskCol = mix(maskCol, mBase.mul(0.45).mul(carved), step(0.5, ex.z));
  col = mix(col, maskCol, isMask);
  col = mix(col, vec3(0.2, 0.3, 0.13).mul(carved).mul(scale.mul(0.5).add(0.6)), isSnake);
  col = mix(col, mix(vec3(0.78, 0.72, 0.6), vec3(0.22, 0.17, 0.12), ex.x.pow(2)).mul(valueNoise2(rp.xz.mul(200)).mul(0.15).add(0.9)), isHorn);
  col = mix(col, vec3(0.008, 0.007, 0.006), isDark);
  col = mix(col, ropeT.rgb.mul(vec3(0.22, 0.18, 0.15)), isHair);
  col = mix(col, card.rgb, isFeather);
  const crysCol = vec3(0.05, 0.4, 0.36);
  col = mix(col, crysCol, isCrys);
  // Glow: the crystal (iD.y), the mask inlays and staff ornaments (iD.z), lit turquoise.
  const glow = vR.w, inlay = vG.x;
  const toEye = normalize(cameraPosition.sub(positionWorld));
  const fres = float(1).sub(abs(dot(normalize(vN.xyz), toEye))).pow(2);
  const crysGlow = isCrys.mul(glow.mul(ex.x.mul(0.7).add(0.5)).add(fres.mul(0.35)).add(0.12));
  const turqGlow = isTurq.mul(inlay.mul(step(0.9, ex.x)).mul(1.6).add(glow.mul(ex.x).mul(0.4)));
  mat.colorNode = Fn(() => col)();
  mat.emissiveNode = vec3(SPIRIT.r, SPIRIT.g, SPIRIT.b).mul(crysGlow.add(turqGlow));
  mat.roughnessNode = mix(mix(float(0.9), float(0.45), max(isBone, isHorn)), float(0.15), max(isCrys, isTurq));
  // Ragged edges (fur, hide, cloth hems), fringes, cards; the dither fade (iD.w).
  const ragN = valueNoise2(vec2(uv.x.mul(38), 0.5)).mul(0.6).add(valueNoise2(vec2(uv.x.mul(110), 3.1)).mul(0.4));
  const ragged = max(isFurF.mul(step(0.5, ex.x.mul(0).add(1))), max(isHide, isWoven));
  const ragDepth = mix(mix(float(0.07), float(0.1), isFurF), float(0.035), isWoven);
  let alpha: N = mix(float(1), step(ragN.mul(ragDepth), ex.x), ragged);
  const fringe = isWoven.mul(step(ex.x, 0.06)).mul(step(0.55, fract(uv.x.mul(70))));
  alpha = alpha.mul(float(1).sub(fringe));
  alpha = mix(alpha, card.a, isFeather);
  // The masks' eye holes, cut along the exact ellipse (front and back shells; the dark recess shows through).
  const eyeDefs = fixedArray(a.manifest.maskEyes.map((e) => new THREE.Vector4(e[0], e[1], e[2], e[3])), 'vec4');
  const eD = eyeDefs.element(int(ex.y.add(0.5)));
  const ua = uv.x.div(0.12), dy = uv.y.sub(eD.y).div(eD.w);
  const inE = (sx: number): N => { const dx = ua.mul(sx).sub(eD.x).div(eD.z); return step(dx.mul(dx).add(dy.mul(dy)), 1); };
  alpha = alpha.mul(float(1).sub(isMask.mul(max(inE(1), inE(-1)))));
  const furCard = isFurF.mul(step(abs(vR.w.mul(0)), 1)).mul(step(0.99, vG.z));
  void furCard;
  const fade = vG.y;
  const dither = fract(sin(dot(floor(positionWorld.xz.mul(300)), vec2(12.9898, 78.233))).mul(43758.5453));
  alpha = alpha.mul(step(dither, fade));
  mat.opacityNode = alpha;
  mat.alphaTest = 0.5;
  mat.alphaToCoverage = true;
  mat.side = THREE.DoubleSide;
  // Thin clothes are seen from both sides: the normal faces the camera.
  const nW = normalize(vN.xyz);
  mat.normalNode = transformNormalToView(nW.mul(step(0, dot(nW, toEye)).mul(2).sub(1)));
  mat.name = 'caller';
  void uvNode; void instanceColor;
  return mat;
}

/** One Spiritcaller's drawn state. */
interface Caller {
  id: number;
  tribe: number;
  p0: THREE.Vector3; p1: THREE.Vector3; h0: THREE.Vector3; h1: THREE.Vector3;
  dir: THREE.Vector3; head: THREE.Vector3; feet: THREE.Vector3;
  lastTick: number;
  speed: number; turnRate: number;
  idleT: number; gaitT: number;
  /** The playing action: clip name, time, and whether it loops until stopped. */
  act: { name: string; t: number; loop: boolean; target: THREE.Vector3 | null; fired: boolean; spell?: number } | null;
  actW: number;
  /** A crossfade from the last drawn pose. */
  from: { rot: Q4[]; pos: V3[] } | null; fromW: number;
  last: { rot: Q4[]; pos: V3[] } | null;
  ust: number; stateT: number; fallT: number; fade: number;
  spring: THREE.Vector3; springV: THREE.Vector3; vel: THREE.Vector3; lift: number;
  glow: number; inlay: number;

  yawOff: number;
  look: { yaw: number; pitch: number };
  light: number;
  crystal: THREE.Vector3;
  /** Her free (left) hand's palm in the world, kept while she casts a Spirit Bolt (the bolts leave from it). */
  palm: THREE.Vector3;
  seen: number;
  /** Step 13b (the new Spiritcaller): wading; her clip and its time (s), the clip she leaves and its fade (1 -> 0). */
  wading: boolean;
  pc: PeopleClip; ph: number; pHold: boolean;
  prev: { clip: PeopleClip; t: number; hold: boolean } | null; prevW: number;
  /** Step 188: her fall (fall.ts), one asked for, and what it starts from: how high she was drawn (m over the sea), the pose. */
  fall: Fall | null; wantFall: FallWhy | null;
  land: THREE.Vector3; flyS: number; wind: boolean; front: boolean;
  drawnM: number; lastPose: Parameters<typeof poseOf>[2];
  /** Seconds since her pose last changed at once (into a fall, out of it): the bone pass fades over it. */
  cutT: number;
  /** Her weight (stride.ts), the slope under her, where her head turns (and toward what, until when), the staff at the last cut. */
  body: Lean; speedWas: number; slope: { x: number; z: number; drop: number }; look3: { x: number; y: number; z: number };
  /** Step 207: how she fights now (callerFight.ts), and how long the last cut's fade lasts (s). */
  fight: CallerFight; cutS: number;
  fadeS: number; staffWas: THREE.Matrix4 | null; staffAt: THREE.Matrix4 | null; aura: number;
}

/** Seconds the bone pass takes to carry her from a cut to her new clip. */
const CUT_S = 0.38;
const ONE3 = new THREE.Vector3(1, 1, 1);
const smoother = (x: number): number => { const t = Math.max(0, Math.min(1, x)); return t * t * t * (t * (t * 6 - 15) + 10); };
const mfP = new THREE.Vector3(), mfQ = new THREE.Quaternion(), mfS = new THREE.Vector3(), mfP2 = new THREE.Vector3(), mfQ2 = new THREE.Quaternion();
/** Between two frames (place and turn; the scale is b's). */
function mixFrames(a: THREE.Matrix4, b: THREE.Matrix4, w: number, out: THREE.Matrix4): THREE.Matrix4 {
  a.decompose(mfP, mfQ, mfS); b.decompose(mfP2, mfQ2, mfS);
  return out.compose(mfP.lerp(mfP2, w), mfQ.slerp(mfQ2, w), mfS);
}

/** Particles: billboards on the CPU, additive. */
class SpiritFx {
  readonly mesh: THREE.InstancedMesh;
  private readonly p: { x: THREE.Vector3; v: THREE.Vector3; life: number; age: number; size: number; grow: number; col: THREE.Color; drag: number; up: number }[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  static readonly MAX = 2000;
  constructor() {
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const d = length(uvNode().sub(0.5)).mul(2);
    mat.colorNode = instanceColor;
    mat.opacityNode = smoothstep(1, 0.0, d).pow(1.6);
    mat.name = 'spirit-fx';
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, SpiritFx.MAX);
    this.mesh.frustumCulled = false;
    this.mesh.count = 1;
    this.mesh.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0));
    this.mesh.setColorAt(0, new THREE.Color(0, 0, 0));
    this.mesh.name = 'spirit-fx';
  }
  get count(): number { return this.p.length; }
  spawn(x: THREE.Vector3, v: THREE.Vector3, life: number, size: number, grow: number, col: THREE.Color, drag = 0.5, up = 0): void {
    if (this.p.length >= SpiritFx.MAX - 1) return;
    this.p.push({ x: x.clone(), v: v.clone(), life, age: 0, size, grow, col: col.clone(), drag, up });
  }
  update(dt: number, camera: THREE.Camera): void {
    const cq = camera.quaternion;
    let n = 0;
    for (let i = this.p.length - 1; i >= 0; i--) {
      const p = this.p[i];
      p.age += dt;
      if (p.age >= p.life) { this.p.splice(i, 1); continue; }
      const upv = this.s.copy(p.x).normalize();
      p.v.multiplyScalar(Math.max(0, 1 - p.drag * dt)).addScaledVector(upv, p.up * dt);
      p.x.addScaledVector(p.v, dt);
    }
    for (const p of this.p) {
      const k = p.age / p.life;
      const env = Math.min(1, k * 6) * (1 - k) ** 1.3;
      const sz = (p.size + p.grow * p.age) * farBoost(camera.position, p.x); // step 17e
      this.m.compose(p.x, this.q.copy(cq), this.s.set(sz, sz, sz));
      this.mesh.setMatrixAt(n + 1, this.m);
      this.mesh.setColorAt(n + 1, this.c.copy(p.col).multiplyScalar(env));
      n++;
    }
    this.mesh.count = n + 1;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

export interface CallerStats { callers: number; drawn: number; far: number; poseMs: number; lightMs: number; particles: number; lightsOn: number; triangles: number }

export class CallerView implements Fighters {
  /** Step 207: everyone she may fight (kin.ts), as last drawn. */
  foes: Fighters | null = null;
  /** Tools (Fight Viewer): one of her clips held at a time (s). */
  held: { id: number; clip: PeopleClip; t: number } | null = null;
  readonly group = new THREE.Group();
  /** Step 22: the Spiritcaller under the cursor (her id; -1 none), outlined. */
  hoverId = -1;
  /** The spirit lights (kept out of group: hiding her must never change the scene's light count, which recompiles
   *  every lit shader). ?spiritlights=0 leaves them out (to measure what they cost). */
  readonly lightGroup = new THREE.Group();
  readonly manifest: CallerManifest;
  readonly callers = new Map<number, Caller>();
  /** Step 14c: Spiritcallers in the fog of war (not drawn, not clickable). */
  readonly hidden = new Set<number>();
  /** Step 16a: a Spiritcaller aboard a canoe or balloon stands in it: her place and floor height (m) by id. */
  readonly perched = new Map<number, { dir: THREE.Vector3; groundM: number }>();
  /** Step 172: one on a Spirit Step (or torn to a Gathering): how far she is light, and how much of her is there. */
  readonly stepping = new Map<number, Stepping>();
  /** Render-only tribe overrides (debug key T cycles the mask and dye). */
  readonly tribeOf = new Map<number, number>();
  readonly lights: THREE.PointLight[] = [];
  /** Step 8: the spirit lights for the shared fire light list (fireLight.ts), nearest the camera first. */
  readonly spiritLights: FireSource[] = [];
  readonly fx = new SpiritFx();
  stats: CallerStats = { callers: 0, drawn: 0, far: 0, poseMs: 0, lightMs: 0, particles: 0, lightsOn: 0, triangles: 0 };
  /** The viewer (unit viewer): one Spiritcaller and the four masks on turntables, or null. */
  viewer: { dir: number[]; heading: number[]; tribe: number; clip: string | null; speed: number; masks: boolean } | null = null;
  private readonly anim: KinAnim;
  private readonly sk: Skeleton;
  private readonly clip: Record<string, CallerManifest['clips'][number]>;
  private readonly poseData: Float32Array;
  private readonly poseTex: THREE.DataTexture;
  private readonly batches: { mesh: THREE.Mesh; geom: THREE.InstancedBufferGeometry; inst: THREE.InstancedInterleavedBuffer; tris: number }[] = [];
  private readonly shadow: { mesh: THREE.Mesh; geom: THREE.InstancedBufferGeometry; inst: THREE.InstancedInterleavedBuffer; tris: number };
  private readonly uTime = uniform(0);
  private frameNo = 0;
  private time = 0;
  private readonly v = new THREE.Vector3();
  constructor(private readonly a: CallerAssets, private readonly ground: (x: number, y: number, z: number) => number, lights = 0) {
    this.group.name = 'spiritcallers';
    this.lightGroup.name = 'spirit-lights';
    this.manifest = a.manifest;
    this.clip = Object.fromEntries(a.manifest.clips.map((c) => [c.name, c]));
    this.anim = { data: a.anim, framesPerBody: a.manifest.framesPerBody, parents: a.manifest.bones.map((b) => b.parent), heads: [a.manifest.head] };
    this.sk = skeleton(a.manifest.bones);
    this.poseData = new Float32Array(TEX_W * MAX_C * 4);
    // The rest pose row (turntable masks): q identity, t 0.
    for (let b = 0; b < NB; b++) this.poseData[(REST_ROW * TEX_W + b * 2) * 4 + 3] = 1;
    this.poseTex = new THREE.DataTexture(this.poseData, TEX_W, MAX_C, THREE.RGBAFormat, THREE.FloatType);
    this.poseTex.magFilter = this.poseTex.minFilter = THREE.NearestFilter;
    this.poseTex.generateMipmaps = false;
    this.poseTex.needsUpdate = true;
    const mat = callerMaterial(a, this.poseTex, this.uTime);
    for (let lod = 0; lod < 2; lod++) this.batches.push(this.makeBatch(lod, mat, `caller-${lod}`, false));
    this.shadow = this.makeBatch(1, mat, 'caller-shadow', true);
    this.shadow.mesh.layers.set(SHADOW_LAYER);
    this.shadow.mesh.layers.enable(FIRE_SHADOW_LAYER);
    for (let i = 0; i < lights; i++) {
      const l = new THREE.PointLight(SPIRIT, 0, 4, 2);
      l.castShadow = false;
      l.name = `spirit-light-${i}`;
      l.position.set(0, 0, 0);
      this.lights.push(l);
      this.lightGroup.add(l);
    }
    this.group.add(this.fx.mesh);
  }

  private makeBatch(lod: number, mat: THREE.Material, name: string, shadow: boolean) {
    const m = this.a.manifest;
    const L = m.lods[lod];
    const geom = new THREE.InstancedBufferGeometry();
    geom.setIndex(new THREE.BufferAttribute(this.a.indices.slice(L.iOff, L.iOff + L.iCount), 1));
    const data = new Float32Array(L.vCount * V_STRIDE);
    const F = m.floatsPerVertex;
    for (let v = 0; v < L.vCount; v++) {
      const s = (L.vOff + v) * F, o = v * V_STRIDE;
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
    const inst = new THREE.InstancedInterleavedBuffer(new Float32Array(MAX_C * 2 * INST_STRIDE), INST_STRIDE, 1);
    INST.forEach((nm, k) => geom.setAttribute(nm, new THREE.InterleavedBufferAttribute(inst, 4, k * 4)));
    geom.instanceCount = 1;
    const mesh = new THREE.Mesh(geom, mat);
    mesh.frustumCulled = false;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.name = name;
    this.group.add(mesh);
    return { mesh, geom, inst, tris: L.iCount / 3 };
  }

  // ---------------------------------------------------------------- step 13b: the new Spiritcaller

  /** The new people's view (null: the old model, drawn here). */
  people: PeopleView | null = null;
  private staffs: SpiritStaffs | null = null;
  private camera: THREE.Camera | null = null;
  /** Her stones' lights near the camera this frame (they take the first of the 6). */
  nearLights = 0;
  /** Her draws this frame (her garments and the staves; her skin and hair share the Kin women's draws), CPU (ms). */
  peopleDraws = 0;
  peopleMs = 0;
  private readonly frus = new THREE.Frustum();
  private readonly frusM = new THREE.Matrix4();
  private readonly frusS = new THREE.Sphere();
  private readonly staffM = new THREE.Matrix4();

  /** Draws the Spiritcallers as the new people (the KinWoman in her outfit, her staff) from now on. */
  setPeople(v: PeopleView, staffs: SpiritStaffs): void {
    this.people = v;
    this.staffs = staffs;
    for (const b of [...this.batches, this.shadow]) b.mesh.visible = false;
  }

  /** Adds every Spiritcaller to the people's view this frame (between its begin and end), and places the staves. */
  drawPeople(V: PeopleView): void {
    const t0 = performance.now();
    const staffs = this.staffs!;
    staffs.begin();
    this.aura.begin(this.lastDt, this.camera);
    const cam = this.camera;
    if (cam) {
      cam.updateMatrixWorld();
      const pc = cam as THREE.PerspectiveCamera;
      this.frus.setFromProjectionMatrix(this.frusM.multiplyMatrices(pc.projectionMatrix, pc.matrixWorldInverse), pc.coordinateSystem, pc.reversedDepth);
    }
    const S = V.a.sexes.woman, F = S.file;
    const dt = Math.min(0.1, this.lastDt);
    let drawn = 0;
    for (const c of this.callers.values()) {
      if (V.full) break;
      if (this.hidden.has(c.id)) continue;
      const st = c.ust === DEAD ? 'dead' : c.ust === DROWNED ? 'drowned' : c.ust !== ALIVE ? 'down' : 'alive';
      const tribe = this.tribeOf.get(c.id) ?? c.tribe;
      let clip = spiritClip({ state: st, speed: c.speed, wading: c.wading, act: boltCast(c) ? 'cast-bolt' : spearCast(c) ? 'cast-spear' : emberCast(c) ? 'cast-ember' : callCast(c) ? 'cast-call' : windCast(c) ? 'cast-wind' : wardCast(c) ? 'cast-ward' : mountainCast(c) ? 'cast-mountain' : quakeCast(c) ? 'cast-quake' : levelCast(c) ? 'cast-level' : riseCast(c) ? 'cast-rise' : feverCast(c) ? 'cast-fever' : hungerCast(c) ? 'cast-hunger' : swarmCast(c) ? 'cast-swarm' : veilCast(c) ? 'cast-veil' : tranceCast(c) ? 'cast-trance' : drakeCast(c) ? 'cast-drake' : warCast(c) ? 'cast-war' : hostCast(c) ? 'cast-host' : stepCast(c) ? 'cast-step' : gatherCast(c) ? 'cast-gather' : c.act?.name ?? null }, tribe);
      const o = c.fight.foe ? this.foe(c.fight.foe) : null, F2 = st === 'alive' && !c.act && !c.fall && !c.wading ? fightClip(c.fight, c.speed, o ? o.feet.distanceTo(c.feet) : 99) : null;
      if (F2) clip = F2;
      const hold = this.held?.id === c.id ? this.held : null;
      if (hold) clip = hold.clip;
      const again = F2 !== null && clip === c.pc && (clip === c.fight.hurt ? c.fight.hurtT : clip === c.fight.as ? c.fight.t : 1) < c.ph - 0.2;
      if (again) { c.cutT = 0; c.cutS = 0.12; c.staffWas = c.staffAt?.clone() ?? null; }
      if (clip !== c.pc) {
        // Changed again before the last change was over: the bone pass carries the pose on from where it was (dead blending).
        if (c.prev && c.prevW > 0.02 && !c.fall) { c.prev = null; c.prevW = 0; c.cutT = 0; c.cutS = F2 ? 0.16 : CUT_S; c.staffWas = c.staffAt?.clone() ?? null; }
        else {
          if (!c.fall) c.prev = { clip: c.pc, t: c.ph, hold: c.pHold };
          c.prevW = 1;
        }
        // Quick into her quick casts, unhurried everywhere else.
        c.fadeS = F2 ? (clip === c.fight.hurt ? 0.08 : clip === c.fight.as ? 0.14 : 0.3) : clip === 'punch' ? 0.16 : clip === 'lift' || clip === 'spirit-ward' ? 0.24 : clip === 'spirit-boss' ? 0.6 : 0.42;
        c.pc = clip;
        c.ph = 0;
      }
      const C = F.clips[clip];
      // A stride she is leaving goes on under the change (feet that stop dead in the air look like a jerk).
      if (c.prev && GAITS.has(c.prev.clip)) { const G = F.clips[c.prev.clip]; c.prev.t = (c.prev.t + Math.min(CALLER_MAX_RATE * dt, (dt * Math.max(0.5, c.speed)) / Math.max(0.1, G.speed * SPIRIT_SCALE))) % clipSeconds(G); }
      // Time in her clip: falls from the fall, gaits by the step (no foot slide), casts and prayer from the action.
      if (st !== 'alive') { c.ph = c.fallT; c.pHold = true; }
      else if (GAITS.has(clip)) { c.ph += Math.min(CALLER_MAX_RATE * dt, (dt * c.speed) / Math.max(0.1, C.speed * SPIRIT_SCALE)); c.pHold = false; }
      else if (F2 && (clip === c.fight.as || clip === c.fight.hurt)) { c.ph = clip === c.fight.as ? c.fight.t : c.fight.hurtT; c.pHold = true; }
      else if (clip === 'point') { c.ph = c.act ? c.act.t : c.ph + dt; c.pHold = true; }
      // Spirit Bolt: the left jab of the punch clip, quick (reaches out by BOLT_CUE) and held out until the act ends.
      else if (clip === 'punch') { c.ph = Math.min(BOLT_REACH, (c.act ? c.act.t : 1) * (BOLT_REACH / BOLT_CUE)); c.pHold = true; }
      // Sky Spear: the overhead lift, fast: both hands (and the staff) thrust up to the sky and held there.
      // Ember Rain (27c): her own clip, played as the act runs (the slam lands on EMBER_CUE).
      else if (clip === 'spirit-ember' || clip === 'spirit-call' || clip === 'spirit-wind' || clip === 'spirit-ward' || clip === 'spirit-mountain' || clip === 'spirit-quake' || clip === 'spirit-level' || clip === 'spirit-rise' || clip === 'spirit-fever' || clip === 'spirit-hunger' || clip === 'spirit-swarm' || clip === 'spirit-veil' || clip === 'spirit-trance' || clip === 'spirit-raptor' || clip === 'spirit-war' || clip === 'spirit-host' || clip === 'spirit-step' || clip === 'spirit-gather') { c.ph = c.act ? c.act.t : 9; c.pHold = true; }
      else if (clip === 'lift') { c.ph = SPEAR_FROM + Math.min(SPEAR_UP, (c.act ? c.act.t : 1) * SPEAR_RATE); c.pHold = true; }
      else if (clip === 'pray') { c.ph = c.act ? c.act.t : c.ph + dt; c.pHold = false; }
      else { c.ph = c.idleT; c.pHold = false; }
      if (GAITS.has(clip)) c.ph %= clipSeconds(C);
      if (hold) { c.ph = hold.t; c.pHold = true; }
      c.prevW = Math.max(0, c.prevW - dt / c.fadeS);
      if (c.prevW <= 0) c.prev = null;
      const A = c.prev ?? { clip, t: c.ph, hold: c.pHold };
      const w = c.prev ? smoother(1 - c.prevW) : 0;
      const [a0, a1, fa] = frameAt(F.clips[A.clip], A.t, A.hold);
      const [b0, b1, fb] = frameAt(C, c.ph, c.pHold);
      // Whirlwind (step 29): she spins once on the spot (the clip holds her arms out for it).
      const q = this.leaning(c, this.basisQuat(c, windCast(c) && c.act ? windSpin(c.act.t) : 0), dt);
      // Step 188: her ragdoll's pose in place of the clips.
      const body = c.fall && !V.bodiesFull ? drawFall(c.fall, V.a, 'woman', q, c.feet, SPIRIT_SCALE, c.fight.foe || c.fight.guard > 0 ? 'spirit-guard' : '') : undefined;
      c.drawnM = c.feet.length() - R;
      c.lastPose = { a: A.clip, at: A.t, ah: A.hold, b: clip, bt: c.ph, bh: c.pHold, w };
      const dist = cam ? c.feet.distanceTo(cam.position) : 0;
      const slot = V.slot('woman', S.start[A.clip] + a0, S.start[A.clip] + a1, fa, S.start[clip] + b0, S.start[clip] + b1, fb, w, { id: c.id, since: c.cutT, dur: body ? 0.08 : c.cutS, switched: c.cutT === 0 }, body ? undefined : this.lookAt(c, q, clip, dt), body ? undefined : this.footing(c, dist, V, A.clip, a0, clip, b0, w, dt), body);
      const seen = !cam || this.frus.intersectsSphere(this.frusS.set(this.frusS.center.copy(c.feet).addScaledVector(c.dir, SPIRIT_TOP * 0.5), c.fall ? (c.wind && c.ust === FLYING ? 9 : 5) : 2.9));
      const step = this.stepping.get(c.id);
      const it: PeopleItem = {
        slot, seen, sex: 'woman', outfit: 'spirit', feet: c.feet, q, scale: SPIRIT_SCALE, tribe,
        tint: 1, hair: 1, near: 1, id: c.id, fade: Math.max(0.001, c.fade * (step?.there ?? 1)), veil: step && step.light > 0 ? steppingVeil(step) : veilCast(c) ? -faceVeil(c.act!.t) : warCast(c) ? warFace(c.act!.t) : 0,
        clip: A.clip, frame: a0, frame1: a1, frac: fa, clipB: clip, frameB: b0, frameB1: b1, fracB: fb, drop: body ? 0 : c.slope.drop, blend: w, carry: false, workProp: false, dust: 0, flame: 0, distance: dist,
        hl: c.id === this.hoverId ? 1 : 0, body,
      };
      V.add(it);
      drawn++;
      // The staff in her hand (the sword's grip), the stone's glow: brighter as she casts.
      const held = V.heldStaff(it, this.staffM);
      if (held) {
        // Through a cut the staff goes from where it was with the hand that holds it.
        const to = c.staffAt = (c.staffAt ?? new THREE.Matrix4()).compose(c.feet, q, ONE3).invert().multiply(held);
        if (c.staffWas && c.cutT < c.cutS) { mixFrames(c.staffWas, to, smoother(c.cutT / c.cutS), to); held.compose(c.feet, q, ONE3).multiply(to); } else c.staffWas = null;
      }
      this.presence(c, it, V, tribe, dist, step?.there ?? 1);
      if (held && (step?.there ?? 1) > 0.5) {
        const tt = this.time + c.id * 1.7;
        const glow = c.ust === DEAD || c.ust === DROWNED || !seen || dist > 90 ? 0 : (0.16 + 0.015 * Math.sin(tt * 2.1)) * (1 + 0.35 * Math.max(0, c.glow - 0.4)) * c.fade;
        staffs.add(held, glow, c.crystal, tribe);
        if (levelCast(c) || riseCast(c)) c.palm.setFromMatrixColumn(held, 1).normalize().multiplyScalar(-STAFF_M).add(c.crystal);
      } else c.crystal.copy(c.feet).addScaledVector(c.dir, 2.8);
      if ((boltCast(c) || callCast(c) || windCast(c) || mountainCast(c) || feverCast(c) || hungerCast(c) || veilCast(c) || tranceCast(c) || drakeCast(c)) && !V.palm(it, 'l', c.palm))
        c.palm.copy(c.feet).addScaledVector(c.dir, 2.1).addScaledVector(c.head, 0.75);
    }
    staffs.end();
    this.aura.end();
    this.peopleDraws = (drawn ? 1 : 0) + staffs.draws;
    this.peopleMs = performance.now() - t0;
    this.stats = { ...this.stats, drawn, far: 0, triangles: 0 };
  }
  private lastDt = 1 / 60;
  /** Her eyes' light, the stones and wisps round her, the signs under her (spiritAura.ts). */
  readonly aura = new SpiritAura();
  private readonly auraHead = new THREE.Matrix4();
  private readonly auraFoot = [new THREE.Vector3(), new THREE.Vector3()];
  private presence(c: Caller, it: PeopleItem, V: PeopleView, tribe: number, dist: number, there: number): void {
    const gone = c.ust === DEAD || c.ust === DROWNED, foot = (n: string, o: THREE.Vector3): THREE.Vector3 => { const B = V.bonePose(it, n, this.auraHead); return B ? o.setFromMatrixPosition(B) : o.set(0, 1, 0); };
    const footL = foot('foot_l', this.auraFoot[0]), footR = foot('foot_r', this.auraFoot[1]);
    // Casting: it rises as she gathers, holds, and dies away after.
    const a = c.act, want = a && a.name !== 'appear' ? (boltCast(c) ? 0.7 : 1) * smooth(0, 0.35, a.t) : 0;
    c.aura += (want - c.aura) * (1 - Math.exp(-this.lastDt * (want > c.aura ? 9 : 2.5)));
    V.spiritPower(tribe, c.aura);
    this.aura.add({ id: c.id, feet: c.feet, q: it.q, scale: it.scale, tribe, slope: c.slope, head: V.bonePose(it, 'head', this.auraHead), rest: V.a.sexes.woman.headRest, footL, footR,
      speed: c.speed, fade: gone ? 0 : c.fade * there, power: want, dist });
  }

  /** Her frame leaning into a start, a stop or a turn, about her feet (heavier and slower than a Kin: half as much). */
  private leaning(c: Caller, q: THREE.Quaternion, dt: number): THREE.Quaternion {
    const acc = dt > 0 ? (c.speed - c.speedWas) / dt : 0;
    c.speedWas = c.speed;
    if (c.fall || c.ust !== ALIVE) { c.body.x = c.body.y = c.body.vx = c.body.vy = 0; return q; }
    stepLean(c.body, dt, c.speed, acc * 0.6, c.speed > 0.8 ? c.turnRate * 0.55 : 0);
    return q.multiply(this.leanQ.set(c.body.x / 2, 0, -c.body.y / 2, 1).normalize());
  }
  private readonly leanQ = new THREE.Quaternion();
  private readonly auraTone = new THREE.Color();
  private readonly sideV = new THREE.Vector3();

  /** The slope under her, eased, and how far her hips come down so that both feet reach the ground (as kin.ts does). */
  private footing(c: Caller, d: number, V: PeopleView, clipA: string, fa: number, clipB: string, fb: number, w: number, dt: number): { x: number; z: number; drop: number } | undefined {
    const s = c.slope, stands = c.ust === ALIVE && !this.perched.has(c.id) && !c.wading && onFeet(clipB), S = V.a.sexes.woman;
    let x = 0, z = 0;
    if (d < 70 && stands) {
      const h = 0.5 / R, u = c.dir, f = c.head, l = this.sideV.crossVectors(u, f);
      const g = (v: THREE.Vector3, k: number): number => this.ground(u.x + v.x * k, u.y + v.y * k, u.z + v.z * k);
      const lim = (a: number): number => Math.max(-SLOPE_MAX, Math.min(SLOPE_MAX, a));
      x = lim(g(l, h) - g(l, -h));
      z = lim(g(f, h) - g(f, -h));
    }
    const k = 1 - Math.exp(-dt * 10);
    s.x += (x - s.x) * k; s.z += (z - s.z) * k; s.drop = 0;
    if (Math.abs(s.x) + Math.abs(s.z) < 0.01) return undefined;
    const at = (bone: string, e: number): number => { const B = S.propBones[bone], a = B[(S.start[clipA] + fa) * 16 + e]; return a + (B[(S.start[clipB] + fb) * 16 + e] - a) * w; };
    s.drop = hipDrop(at('foot_l', 12), at('foot_l', 14), at('foot_r', 12), at('foot_r', 14), s.x, s.z);
    return s;
  }

  /** Her head: to a cast's target; walking, ahead into her turn; else the stance's own slow look. */
  private lookAt(c: Caller, q: THREE.Quaternion, clip: string, dt: number): { x: number; y: number; z: number } {
    const l = c.look3;
    let to: [number, number] | null = null;
    if (c.ust === ALIVE && c.act?.target && clip === 'punch') {
      const v = this.v.copy(c.act.target).sub(c.feet).addScaledVector(c.dir, -2.4).applyQuaternion(this.leanQ.copy(q).invert());
      to = lookTurn(v.x, v.y, v.z, 0, 0);
    } else if (c.ust === ALIVE && c.speed > 0.4) to = [Math.max(-0.45, Math.min(0.45, c.turnRate * 0.3)), 0];
    const k = 1 - Math.exp(-dt * 4);
    l.x += ((to ? to[0] : 0) - l.x) * k; l.y += ((to ? to[1] : 0) - l.y) * k; l.z += ((to ? -to[0] * 0.12 : 0) - l.z) * k;
    return l;
  }

  /** Her staff's tip (crystal) in the world, or null if she isn't drawn. */
  crystalOf(id: number): THREE.Vector3 | null {
    const c = this.callers.get(id);
    return c && !this.hidden.has(id) ? c.crystal : null;
  }

  /** What she looks like from far (Spirit Step's reflections). */
  figureOf(id: number): { man: boolean; size: number; fwd: THREE.Vector3 } | null {
    const c = this.callers.get(id);
    return c ? { man: false, size: SPIRIT_SCALE, fwd: c.head } : null;
  }

  /** Her free hand while she casts a Spirit Bolt (where the bolts leave from), or null. */
  boltHand(id: number): THREE.Vector3 | null {
    const c = this.callers.get(id);
    return c && (boltCast(c) || spearCast(c)) ? c.palm : null;
  }

  /** The foot of her staff while she casts Level Ground (its light runs from the stone to there), or null. */
  levelStaff(id: number): THREE.Vector3 | null {
    const c = this.callers.get(id);
    return c && levelCast(c) ? c.palm : null;
  }

  /** Her staff's foot while she casts Rising Path (its stone is crystalOf: light and grit trail behind both), or null. */
  riseStaff(id: number): THREE.Vector3 | null {
    const c = this.callers.get(id);
    return c && riseCast(c) ? c.palm : null;
  }

  /** Step 31: her free hand while she casts Fire Mountain (pressed to the earth: the cracks run from it), or null. */
  mountainHand(id: number): THREE.Vector3 | null {
    const c = this.callers.get(id);
    return c && mountainCast(c) ? c.palm : null;
  }

  /** Step 59: her free hand while she casts Wasting Fever (the cloud is blown from it), or null. */
  tranceHand(id: number): THREE.Vector3 | null {
    const c = this.callers.get(id);
    return c && tranceCast(c) ? c.palm : null;
  }

  veilHand(id: number): THREE.Vector3 | null {
    const c = this.callers.get(id);
    return c && veilCast(c) ? c.palm : null;
  }

  feverHand(id: number): THREE.Vector3 | null {
    const c = this.callers.get(id);
    return c && feverCast(c) ? c.palm : null;
  }

  /** Step 28: her free hand while she casts Call of Kin (where the orb leaves from), or null. */
  /** Step 64: where a Spiritcaller's feet are drawn now (null: not drawn). */
  feetOf(id: number): THREE.Vector3 | null {
    return this.callers.get(id)?.feet ?? null;
  }

  callHand(id: number): THREE.Vector3 | null {
    const c = this.callers.get(id);
    return c && callCast(c) ? c.palm : null;
  }

  /** Starts an action on a Spiritcaller: 'cast-small', 'cast-big', 'channel' (toggles), 'appear', 'prayer' (toggles), 'strike'. */
  play(id: number, name: string, target: THREE.Vector3 | null = null, spell = -1): void {
    const c = this.callers.get(id);
    if (!c || c.ust !== ALIVE) return;
    const clip = this.clip[name];
    if (!clip) return;
    if (clip.loop && c.act?.name === name) { c.act = null; return; }
    this.crossFrom(c);
    c.act = { name, t: 0, loop: clip.loop, target: target?.clone() ?? null, fired: false, spell };
    if (name === 'appear') { c.fade = 0; c.actW = 1; }
  }
  /** Animation viewer: stop her action (fully visible again, in case "appear" was cut short). */
  stopAct(id: number): void {
    const c = this.callers.get(id);
    if (!c) return;
    if (c.act) this.crossFrom(c);
    c.act = null;
    c.fade = 1;
  }
  cycleTribe(id: number): void {
    const c = this.callers.get(id);
    if (!c) return;
    this.tribeOf.set(id, ((this.tribeOf.get(id) ?? c.tribe) + 1) % 4);
  }
  private crossFrom(c: Caller): void {
    if (c.last) { c.from = { rot: c.last.rot.map((q) => [...q] as Q4), pos: c.last.pos.map((p) => [...p] as V3) }; c.fromW = 1; }
  }

  /** Her feet on the drawn ground, or on a vessel's floor (step 16a). */
  private placeFeet(c: Caller): void {
    const perch = this.perched.get(c.id);
    if (perch) {
      c.dir.copy(perch.dir);
      c.feet.copy(c.dir).multiplyScalar(R + perch.groundM);
      // Step 238: it is the vessel that moves, not her feet.
      c.speed = c.turnRate = 0;
    } else c.feet.copy(c.dir).multiplyScalar(R + this.ground(c.dir.x, c.dir.y, c.dir.z) + (this.stepping.get(c.id)?.y ?? 0)); // (Spirit Step: down through the water, and up out of it)
  }

  // ---------------------------------------------------------------- step 207: her fights
  private foe(id: number): Fighter | null { return id ? this.foes?.fighter(id) ?? this.fighter(id) : null; }
  fighter(id: number): Fighter | null {
    const c = this.callers.get(id);
    if (!c) return null;
    const pose = c.ust === DEAD || c.ust === DROWNED || c.ust === FLYING ? 'gone' : c.fall && c.fall.riseT > 0.2 ? 'rising' : c.fall || c.ust !== ALIVE ? 'lying' : 'up';
    return { id, dir: c.dir, feet: c.feet, head: c.head, blow: c.fight.last ?? '', pose, tall: true };
  }
  /** Step 225: the Shamans the player sees on their feet, for those who worship them (kin.ts). */
  leaders(units: readonly Unit[]): { tribe: number; feet: THREE.Vector3; still: boolean }[] {
    const out: { tribe: number; feet: THREE.Vector3; still: boolean }[] = [];
    for (const u of units) {
      const c = this.callers.get(u.id);
      if (c && u.state === ALIVE && !c.fall && !u.vessel && !u.inside && !this.hidden.has(u.id)) out.push({ tribe: u.tribe, feet: c.feet, still: !u.walking && c.speed < 0.5 });
    }
    return out;
  }
  boneOf(id: number, bone: string, out: THREE.Vector3): boolean {
    const c = this.callers.get(id), a = this.people?.a;
    if (!c || !a) return false;
    const S = a.sexes.woman, k = S.rig.at[bone] * 8 + 4;
    if (c.fall) { out.set(c.fall.pose[k], c.fall.pose[k + 1], c.fall.pose[k + 2]).multiplyScalar(SPIRIT_SCALE).applyQuaternion(c.fall.drawnQ).add(c.fall.drawnFeet); return true; }
    const L = c.lastPose, data = a.boneTex.image.data as Float32Array;
    if (!L) { out.copy(c.feet).addScaledVector(c.dir, 1.5); return true; }
    out.set(0, 0, 0);
    for (const [clip, t, hold, w] of [[L.a, L.at, L.ah, 1 - L.w], [L.b, L.bt, L.bh, L.w]] as const) {
      const [f0, f1, f] = frameAt(S.file.clips[clip], t, hold);
      for (const [r, x] of [[f0, w * (1 - f)], [f1, w * f]] as const) {
        const o = (a.rowBase.woman + S.start[clip] + r) * S.cols * 8 + k;
        out.x += data[o] * x; out.y += data[o + 1] * x; out.z += data[o + 2] * x;
      }
    }
    out.multiplyScalar(SPIRIT_SCALE).applyQuaternion(this.basisQuat(c)).add(c.feet);
    return true;
  }
  /** Tools (Fight Viewer): her blow drawn now. */
  blowDrawn(id: number): string { return this.callers.get(id)?.fight.as ?? ''; }
  /** A blow has landed on her: she gives to it (away: from the one who struck, on the ground). */
  struck(id: number, blow: string, away: THREE.Vector3): void {
    const c = this.callers.get(id);
    if (!c || c.ust !== ALIVE || c.fall || c.act) return;
    if (!struckStaff(c.fight, blow)) {
      // (Half-way through her own blow: only her weight shows it.)
      const left = this.sideV.crossVectors(c.dir, c.head);
      c.body.vx += away.dot(c.head) * 0.5; c.body.vy += away.dot(left) * 0.5;
    }
  }
  private fighting(c: Caller, dt: number): void {
    const f = c.fight, up = c.ust === ALIVE && !c.fall;
    stepClocks(f, dt, up || (c.ust === ALIVE && !!c.fall && c.fall.riseT > 0));
    if (!up) { f.stepIn = f.room = f.stepTo = 0; return; }
    const o = this.foe(f.foe), bone = strikeBone(f);
    const at = o && o.pose !== 'gone' && o.pose !== 'lying' ? this.v.copy(o.feet).sub(c.feet).dot(c.head) : 0;
    const hit = o && bone && (this.foes?.boneOf(o.id, bone, this.v) || this.boneOf(o.id, bone, this.v)) ? this.v.sub(c.feet).dot(c.head) : null;
    const by = stepRoom(f, dt, at, hit, SPIRIT_SCALE);
    if (Math.abs(by) < 1e-3 || this.perched.has(c.id)) return;
    c.feet.addScaledVector(c.head, by);
    const l = 1 / c.feet.length();
    c.feet.multiplyScalar(l * (R + this.ground(c.feet.x * l, c.feet.y * l, c.feet.z * l)));
  }

  /** Step 188: thrown, killed or shaken off her feet she falls as everyone does (fall.ts), and gets up where she came to rest. */
  private falling(c: Caller, dt: number): void {
    c.cutT += dt;
    const a = this.people!.a, floor = this.perched.get(c.id), ground = floor ? () => floor.groundM : this.ground;
    if (c.wantFall) {
      const why = c.wantFall, g = c.feet.length() - R, high = why === 'thrown' && c.lastPose && c.drawnM - g > 1 ? c.drawnM - g : 0;
      c.wantFall = null;
      c.cutS = CUT_S;
      c.fall = startFall(a, 'woman', {
        why, pose: c.fall?.pose ?? poseOf(a, 'woman', c.lastPose), q: this.basisQuat(c), feet: c.dir.clone().multiplyScalar(R + g + high), scale: SPIRIT_SCALE,
        land: c.land, flyS: c.flyS, wind: c.wind, front: c.front, speed: c.speed, high, rnd: (k) => seedU((c.id * 2654435761 + this.frameNo * 40503) >>> 0, k) * 2 - 1,
      });
      c.cutT = 0;
    }
    // (Up, and swinging already: straight into the blow.)
    const swings = c.ust === ALIVE && c.fight.as !== null && c.fight.t > 0.05;
    if (c.fall && (!stepFall(c.fall, dt, c.ust, c.stateT / 10, c.speed, c.feet, SPIRIT_SCALE, ground, true) || swings)) {
      c.cutS = swings ? 0.18 : CUT_S;
      c.fall = null;
      c.prev = null;
      c.cutT = 0;
    }
  }

  update(units: readonly Unit[], tick: number, alpha: number, camera: THREE.Camera, dt: number): void {
    const t0 = performance.now();
    this.frameNo++;
    this.time += dt;
    this.lastDt = dt;
    this.uTime.value = this.time;
    const S = SPHERE_UNITS;
    for (const u of units) {
      let c = this.callers.get(u.id);
      if (!c) {
        const d = new THREE.Vector3(u.p[0] / S, u.p[1] / S, u.p[2] / S);
        const h = new THREE.Vector3(u.h[0], u.h[1], u.h[2]).normalize();
        c = this.newCaller(u.id, u.tribe, d, h);
        c.lastTick = tick;
        this.callers.set(u.id, c);
      }
      if (c.lastTick !== tick) {
        c.p0.copy(c.p1); c.h0.copy(c.h1);
        c.p1.set(u.p[0] / S, u.p[1] / S, u.p[2] / S);
        c.h1.set(u.h[0], u.h[1], u.h[2]).normalize();
        c.lastTick = tick;
      }
      if (u.state !== c.ust) {
        this.crossFrom(c);
        if (u.state === FLYING) {
          c.wantFall = 'thrown';
          c.land.set(u.land[0] / S, u.land[1] / S, u.land[2] / S).normalize();
          c.flyS = u.flyN / 10;
          c.wind = u.knock === 3;
        } else if (u.state === DROWNED) c.fall = c.wantFall = null;
        else if (c.ust === ALIVE && u.state === DEAD) {
          c.wantFall = 'dies';
          c.front = !u.deathBack;
        } else if (c.ust === ALIVE && u.state === DOWN) c.wantFall = 'shaken';
        c.ust = u.state;
        c.fallT = 0;
        if (u.state !== ALIVE) c.act = null;
      }
      c.stateT = Math.max(0, u.stateT - alpha);
      c.wading = u.wading && u.state === ALIVE;
      // Step 64: kneeling in prayer at the Hall of the First Ones (step 217: or at a Watcher Head).
      const hallPraying = u.state === ALIVE && u.order === ORDER_ACT && u.act === DO_PRAY && u.acting;
      if (hallPraying && c.act?.name !== 'prayer' && this.clip.prayer) this.play(u.id, 'prayer');
      else if (!hallPraying && c.act?.name === 'prayer') { this.crossFrom(c); c.act = null; }
      c.seen = this.frameNo;
      const f = c.fight;
      f.foe = u.state === ALIVE && u.order === ORDER_ATTACK ? u.foeU : 0;
      if (u.swing !== f.swing) {
        f.swing = u.swing;
        const ago = (tick - u.swing + alpha) * 0.1;
        if (u.swing >= 0 && ago < 1 && u.state === ALIVE && (u.foeU || u.foeB)) swingStaff(f, u.id, u.swing, ago, u.swingKind === 2, this.foe(u.foeU));
      }
      this.place(c, alpha, dt);
    }
    for (const [id, c] of this.callers) if (c.seen !== this.frameNo && id >= 0) this.callers.delete(id);
    if (this.viewer) {
      const v = this.viewer;
      let c = this.callers.get(-1);
      const d = new THREE.Vector3().fromArray(v.dir).normalize();
      const h = new THREE.Vector3().fromArray(v.heading);
      h.addScaledVector(d, -h.dot(d)).normalize();
      if (!c) { c = this.newCaller(-1, v.tribe, d, h); this.callers.set(-1, c); }
      c.tribe = v.tribe;
      c.dir.copy(d); c.head.copy(h); c.p0.copy(d); c.p1.copy(d);
      c.speed = v.speed;
      c.seen = this.frameNo;
    } else this.callers.delete(-1);

    const tP = performance.now();
    const cam = camera.position;
    const list = [...this.callers.values()];
    if (this.people) {
      // Step 13b: the new Spiritcaller is posed and drawn with the people (drawPeople, called by the Kin's view);
      // here only her logic, her light and the particles.
      this.camera = camera;
      for (const c of list) {
        this.placeFeet(c);
        this.animate(c, dt);
        this.fighting(c, dt);
        this.falling(c, dt);
      }
      const tL = performance.now();
      this.spirit(list, dt, camera);
      this.fx.update(dt, camera);
      this.nearLights = Math.min(6, this.spiritLights.filter((l) => cam.distanceToSquared(this.v.set(l.x, l.y, l.z)) < 40 * 40).length);
      this.stats = { ...this.stats, callers: list.length, poseMs: 0, lightMs: performance.now() - tL, particles: this.fx.count, lightsOn: this.spiritLights.length };
      return;
    }
    const near: { c: Caller; row: number }[] = [];
    const far: { c: Caller; row: number }[] = [];
    let row = 0;
    for (const c of list) {
      this.placeFeet(c);
      const dist = c.feet.distanceTo(cam);
      this.animate(c, dt);
      // Every caller gets a pose row (there are at most a few); the distance picks the mesh.
      const r = row < REST_ROW ? row++ : REST_ROW;
      if (dist < CALLER_FAR_M) near.push({ c, row: r });
      else far.push({ c, row: r });
    }
    for (const n of near) if (n.row !== REST_ROW) this.pose(n.c, n.row, dt);
    for (const n of far) if (n.row !== REST_ROW) this.poseFar(n.c, n.row);
    this.poseTex.needsUpdate = row > 0;
    const poseMs = performance.now() - tP;

    // Instances.
    const write = (b: (typeof this.batches)[number], items: { c: Caller; row: number; mask?: number; at?: THREE.Vector3; spin?: number }[]): void => {
      const f = b.inst.array as Float32Array;
      items.forEach((it, i) => {
        const c = it.c;
        const o = i * INST_STRIDE;
        const q = this.basisQuat(c, it.spin);
        const at = it.at ?? c.feet;
        const tribe = it.mask ?? (this.tribeOf.get(c.id) ?? c.tribe);
        f.set([at.x, at.y, at.z, it.row, q.x, q.y, q.z, q.w, tribe, c.glow, c.inlay, it.mask !== undefined ? 1 : c.fade, c.spring.x, c.spring.y, c.spring.z, c.lift, it.mask !== undefined ? 1 : 0, 0, 0, 0], o);
      });
      // Never draw zero instances: the batch would drop out of the frame and its shader compile when it comes back
      // (a 200 ms hitch). With none, one placeholder: faded out (iD.w = 0, every fragment discarded), collapsed.
      if (!items.length) f.fill(0, 0, INST_STRIDE);
      b.geom.instanceCount = Math.max(1, items.length);
      b.mesh.visible = true;
      b.inst.needsUpdate = true;
    };
    const nearItems: { c: Caller; row: number; mask?: number; at?: THREE.Vector3; spin?: number }[] = near.map((x) => ({ c: x.c, row: x.row }));
    // The viewer's turntable masks: in a row beside her, spinning, on the rest pose.
    const vc = this.callers.get(-1);
    if (this.viewer?.masks && vc) {
      const up = vc.dir;
      const side = new THREE.Vector3().crossVectors(up, vc.head).normalize();
      for (let k = 0; k < 4; k++) {
        const at = vc.feet.clone().addScaledVector(side, -1.2 - k * 0.55).addScaledVector(up, -0.35);
        nearItems.push({ c: vc, row: REST_ROW, mask: k, at, spin: this.time * 0.6 + k });
      }
    }
    write(this.batches[0], nearItems);
    write(this.batches[1], far);
    write(this.shadow, near.map((x) => ({ c: x.c, row: x.row })));
    // Lights and particles.
    const tL = performance.now();
    this.spirit(list, dt, camera);
    this.fx.update(dt, camera);
    this.stats = {
      callers: list.length, drawn: near.length, far: far.length, poseMs, lightMs: performance.now() - tL, particles: this.fx.count,
      lightsOn: this.lights.filter((l) => l.intensity > 0).length,
      triangles: nearItems.length * this.batches[0].tris + far.length * this.batches[1].tris,
    };
    void t0;
  }

  private newCaller(id: number, tribe: number, d: THREE.Vector3, h: THREE.Vector3): Caller {
    return {
      id, tribe, p0: d.clone(), p1: d.clone(), h0: h.clone(), h1: h.clone(), dir: d.clone(), head: h.clone(), feet: new THREE.Vector3(),
      lastTick: -1, speed: 0, turnRate: 0, idleT: Math.random() * 10, gaitT: 0, act: null, actW: 0, from: null, fromW: 0, last: null,
      ust: ALIVE, stateT: 0, fallT: 0, fade: 1, spring: new THREE.Vector3(), springV: new THREE.Vector3(), vel: new THREE.Vector3(), lift: 0,
      glow: 0.2, inlay: 0, yawOff: 0, look: { yaw: 0, pitch: 0 }, light: 0, crystal: new THREE.Vector3(), palm: new THREE.Vector3(), seen: 0,
      wading: false, pc: 'spirit-stand', ph: 0, pHold: false, prev: null, prevW: 0,
      body: newLean(), speedWas: 0, slope: { x: 0, z: 0, drop: 0 }, look3: { x: 0, y: 0, z: 0 }, fadeS: 0.4, staffWas: null, staffAt: null, aura: 0,
      fall: null, wantFall: null, land: d.clone(), flyS: 0, wind: false, front: false, drawnM: 0, lastPose: null, cutT: 1e3, fight: newCallerFight(), cutS: CUT_S,
    };
  }

  private place(c: Caller, alpha: number, dt: number): void {
    c.dir.copy(c.p0).lerp(c.p1, alpha).normalize();
    const nh = this.v.copy(c.h0).lerp(c.h1, alpha);
    if (nh.lengthSq() < 1e-6) nh.copy(c.h1);
    nh.addScaledVector(c.dir, -nh.dot(c.dir)).normalize();
    const prev = c.head.clone();
    c.head.copy(nh);
    const sp = c.p1.distanceTo(c.p0) * R * 10;
    c.speed += (sp - c.speed) * Math.min(1, dt * 8);
    const turn = Math.atan2(prev.clone().cross(c.head).dot(c.dir), prev.dot(c.head)) / Math.max(1e-3, dt);
    c.turnRate += (turn - c.turnRate) * Math.min(1, dt * 6);
  }

  /** Model-space frame to world: x = her left, y = up, z = forward (plus a turn towards a cast's target). */
  private basisQuat(c: Caller, spin?: number): THREE.Quaternion {
    const up = c.dir, fwd = c.head.clone();
    const yaw = (spin ?? 0) + c.yawOff;
    if (yaw) fwd.applyAxisAngle(up, yaw);
    const left = new THREE.Vector3().crossVectors(up, fwd).normalize();
    const m = new THREE.Matrix4().makeBasis(left, up, fwd);
    return new THREE.Quaternion().setFromRotationMatrix(m);
  }

  private animate(c: Caller, dt: number): void {
    c.idleT += dt;
    if (c.act) {
      c.act.t += dt;
      const clip = this.clip[c.act.name];
      const dur = boltCast(c) ? BOLT_ACT : spearCast(c) ? SPEAR_ACT : emberCast(c) ? EMBER_ACT : callCast(c) ? CALL_ACT : windCast(c) ? WIND_ACT : wardCast(c) ? WARD_ACT : mountainCast(c) ? MOUNTAIN_ACT : quakeCast(c) ? QUAKE_ACT : levelCast(c) ? LEVEL_ACT : riseCast(c) ? RISE_ACT : feverCast(c) ? FEVER_ACT : hungerCast(c) ? HUNGER_ACT : swarmCast(c) ? SWARM_ACT : veilCast(c) ? VEIL_ACT : tranceCast(c) ? TRANCE_ACT : drakeCast(c) ? DRAKE_ACT : warCast(c) ? WAR_ACT : hostCast(c) ? HOST_ACT : stepCast(c) ? STEP_ACT : gatherCast(c) ? GATHER_ACT : clip.frames / this.manifest.fps;
      if (!c.act.loop && c.act.t >= dur) { this.crossFrom(c); c.act = null; }
    }
    // Moving cancels an action (but not a fall). Step 159: a cast begun as she comes to a stop plays all the same.
    if (c.act && c.speed > 0.4 && c.act.name !== 'appear' && ((c.act.spell ?? -1) < 0 || c.act.t > 0.5)) { this.crossFrom(c); c.act = null; }
    if (c.ust !== ALIVE) c.fallT += dt;
    c.fromW = Math.max(0, c.fromW - dt / 0.3);
    // Fade: in during appear; out while dead (the last 2.5 s) or drowning.
    if (c.act?.name === 'appear') c.fade = smooth(0.0, 0.9, c.act.t);
    else if (c.ust === DEAD) c.fade = Math.min(1, c.stateT / 25);
    else if (c.ust === DROWNED) c.fade = Math.max(0, 1 - c.fallT / 1.2);
    else c.fade = Math.min(1, c.fade + dt * 2);
    // Turn towards a cast's target (render only): up to 70 degrees, back when the cast ends.
    let want = 0;
    if (c.act?.target) {
      const to = c.act.target.clone().sub(c.feet);
      to.addScaledVector(c.dir, -to.dot(c.dir));
      if (to.lengthSq() > 0.25) {
        const left = new THREE.Vector3().crossVectors(c.dir, c.head);
        want = Math.max(-1.2, Math.min(1.2, Math.atan2(to.dot(left), to.dot(c.head))));
      }
    }
    c.yawOff += (want - c.yawOff) * Math.min(1, dt * 3);
    // Springs: the body's acceleration (local), damped; the casting lift.
    const vel = this.v.copy(c.head).multiplyScalar(c.speed);
    const acc = vel.clone().sub(c.vel).divideScalar(Math.max(1e-3, dt));
    c.vel.copy(vel);
    const left = new THREE.Vector3().crossVectors(c.dir, c.head);
    const accL = new THREE.Vector3(acc.dot(left), 0, acc.dot(c.head));
    const k = 60, damp = 9;
    const force = accL.multiplyScalar(-0.012).addScaledVector(c.spring, -k).addScaledVector(c.springV, -damp);
    c.springV.addScaledVector(force, Math.min(dt, 0.05));
    c.spring.addScaledVector(c.springV, Math.min(dt, 0.05));
    c.spring.z += (-0.05 * Math.min(1, c.speed / 2.5) - c.spring.z) * Math.min(1, dt * 2) * 0.3;
    c.spring.clampLength(0, 0.2);
    let lift = 0;
    const a = c.act;
    if (a) {
      const cue = this.clip[a.name].cue ?? 0;
      if (a.name === 'cast-big') lift = smooth(0.3, cue, a.t) * (1 - smooth(cue + 0.6, cue + 1.6, a.t));
      else if (a.name === 'cast-small') lift = 0.35 * smooth(0.2, cue, a.t) * (1 - smooth(cue + 0.3, cue + 1.2, a.t));
      else if (a.name === 'channel') lift = 0.4 + 0.08 * Math.sin(a.t * 3);
      else if (a.name === 'appear') lift = 1 - smooth(0.3, 2.0, a.t);
      // Whirlwind: her hair, panels and feathers flare out as she spins.
      if (windCast(c)) lift = Math.max(lift, 1.3 * smooth(WIND_SPIN[0], WIND_SPIN[0] + 0.15, a.t) * (1 - smooth(WIND_SPIN[1], WIND_SPIN[1] + 0.3, a.t)));
      // Sky Spear: her cloak and feathers lift and stand out as the lightning goes up through her.
      if (spearCast(c)) lift = Math.max(lift, 1.7 * smooth(0.08, 0.35, a.t) * (1 - smooth(SPEAR_CUE + 0.15, SPEAR_CUE + 0.6, a.t)));
    }
    c.lift += (lift - c.lift) * Math.min(1, dt * 6);
  }

  /** Two rows (and the share between them) of a clip at time t. */
  private rows(name: string, t: number): [number, number, number] {
    const c = this.clip[name];
    const f = Math.max(0, t * this.manifest.fps);
    if (c.loop) {
      const x = f % c.frames;
      const i = Math.floor(x);
      return [c.start + i, c.start + i + 1, x - i];
    }
    const x = Math.min(c.frames - 1, f);
    const i = Math.floor(x);
    return [c.start + i, c.start + Math.min(c.frames - 1, i + 1), x - i];
  }
  private sample(name: string, t: number): { rot: Q4[]; pos: V3[] } {
    const [a, b, w] = this.rows(name, t);
    return blendPose(this.anim, 0, a, b, w);
  }

  /** Far away (a few pixels): the baked row as it is (the bake stores q and t = pos - q head, the texture's own
   *  format), no blends, IK or look; nothing allocated. */
  private poseFar(c: Caller, row: number): void {
    const fps = this.manifest.fps;
    let name = 'idle', t = c.idleT;
    if (c.ust === DEAD || c.ust === DROWNED) { name = 'die'; t = c.fallT; }
    else if (c.ust !== ALIVE) { name = 'knock-back'; t = c.fallT; }
    else if (c.act) { name = c.act.name; t = c.act.t; }
    else if (c.speed > 0.3) { name = 'walk'; t = c.idleT * Math.min(CALLER_MAX_RATE, Math.max(0.6, c.speed / this.clip[name].speed)); }
    const clip = this.clip[name];
    const f = Math.floor(t * fps);
    const r = clip.start + (clip.loop ? f % clip.frames : Math.min(clip.frames - 1, f));
    this.poseData.set(this.anim.data.subarray(r * NB * 8, (r + 1) * NB * 8), row * TEX_W * 4);
    c.crystal.copy(c.feet).addScaledVector(c.dir, 1.9);
  }

  private pose(c: Caller, row: number, dt: number): void {
    const H = this.manifest.head;
    let p: { rot: Q4[]; pos: V3[] };
    if (c.ust === FLYING || c.ust === DOWN || c.ust === DEAD || c.ust === DROWNED) {
      const dead = c.ust === DEAD || c.ust === DROWNED;
      const gu = this.clip['get-up-back'];
      const guDur = gu.frames / this.manifest.fps;
      const left = c.stateT / 10;
      if (!dead && c.ust === DOWN && left < guDur) p = this.sample('get-up-back', guDur - left);
      else p = this.sample(dead ? 'die' : 'knock-back', c.fallT);
    } else {
      // Gait: idle, walk, run by speed (the clips' natural speeds set the playback rate, so feet don't slide).
      const sp = c.speed;
      const walk = this.clip.walk, run = this.clip.run;
      const wRun = 0, wMove = smooth(0.08, 0.45, sp);
      const rate = sp > 0.05 ? sp / (walk.speed * (1 - wRun) + run.speed * wRun) : 0;
      c.gaitT += dt * Math.min(CALLER_MAX_RATE, Math.max(0.6, rate)) * (wMove > 0 ? 1 : 0);
      const cyc = (c.gaitT * this.manifest.fps) / walk.frames;
      let base: { rot: Q4[]; pos: V3[] };
      const turning = sp < 0.2 && Math.abs(c.turnRate) > 0.6;
      const idleName = turning ? (c.turnRate > 0 ? 'turn-left' : 'turn-right') : 'idle';
      base = this.sample(idleName, turning ? (c.idleT % 1.6) : c.idleT);
      if (wMove > 0.001) {
        let g = this.sample('walk', (cyc * walk.frames) / this.manifest.fps);
        if (wRun > 0.001) g = mixPoses(g, this.sample('run', ((cyc * run.frames) / this.manifest.fps)), wRun, this.sk, H);
        base = mixPoses(base, g, wMove, this.sk, H);
      }
      p = base;
      if (c.act) {
        const clip = this.clip[c.act.name];
        const dur = clip.frames / this.manifest.fps;
        const inW = smooth(0, 0.3, c.act.t), outW = clip.loop ? 1 : 1 - smooth(dur - 0.35, dur, c.act.t);
        const w = c.act.name === 'appear' ? 1 : inW * outW;
        p = mixPoses(p, this.sample(c.act.name, c.act.t), w, this.sk, H);
      }
      // Foot IK on the drawn ground.
      const up = c.dir, fwd = c.head, lf = new THREE.Vector3().crossVectors(up, fwd);
      const g0 = this.ground(c.dir.x, c.dir.y, c.dir.z);
      const aboard = this.perched.has(c.id);
      const groundAt = (v: V3): number => {
        if (aboard) return 0;
        const w = this.v.copy(c.feet).addScaledVector(lf, v[0]).addScaledVector(fwd, v[2]).normalize();
        return this.ground(w.x, w.y, w.z) - g0;
      };
      applyLayers(p.rot, p.pos, this.sk, H, { stoop: 0, swing: 1, gaitW: 0, sway: 0, laugh: null, lean: 0, ground: groundAt });
      // Look at a cast's target (the body already turns part of the way).
      if (c.act?.target) {
        const to = c.act.target.clone().sub(c.feet);
        const yaw = Math.atan2(to.dot(lf), to.dot(fwd)) - c.yawOff;
        const pitch = Math.atan2(to.dot(up) - 1.6, Math.hypot(to.dot(lf), to.dot(fwd)));
        c.look.yaw += (Math.max(-0.8, Math.min(0.8, yaw)) - c.look.yaw) * Math.min(1, dt * 5);
        c.look.pitch += (Math.max(-0.5, Math.min(0.3, pitch)) - c.look.pitch) * Math.min(1, dt * 5);
      } else {
        c.look.yaw *= Math.max(0, 1 - dt * 3);
        c.look.pitch *= Math.max(0, 1 - dt * 3);
      }
      if (Math.abs(c.look.yaw) + Math.abs(c.look.pitch) > 0.01) applyLook(p.rot, p.pos, this.sk, c.look.yaw, c.look.pitch, 0);
    }
    if (c.from && c.fromW > 0) p = mixPoses(c.from, p, 1 - smooth(0, 1, c.fromW), this.sk, H);
    c.last = p;
    // Write the row: per bone q and t = pos - q head.
    const d = this.poseData;
    for (let b = 0; b < NB; b++) {
      const q = p.rot[b], h = H[b];
      const o = (row * TEX_W + b * 2) * 4;
      d[o] = q[0]; d[o + 1] = q[1]; d[o + 2] = q[2]; d[o + 3] = q[3];
      const x = q[0], y = q[1], z = q[2], w = q[3];
      const tx = 2 * (y * h[2] - z * h[1]), ty = 2 * (z * h[0] - x * h[2]), tz = 2 * (x * h[1] - y * h[0]);
      const rx = h[0] + w * tx + (y * tz - z * ty), ry = h[1] + w * ty + (z * tx - x * tz), rz = h[2] + w * tz + (x * ty - y * tx);
      d[o + 4] = p.pos[b][0] - rx; d[o + 5] = p.pos[b][1] - ry; d[o + 6] = p.pos[b][2] - rz; d[o + 7] = 0;
    }
    // The crystal in the world (for the light and particles).
    const sb = this.manifest.staff.bone, cr = this.manifest.staff.crystal;
    const q = p.rot[sb], hb = H[sb];
    const rel = new THREE.Vector3(cr[0] - hb[0], cr[1] - hb[1], cr[2] - hb[2]).applyQuaternion(new THREE.Quaternion(q[0], q[1], q[2], q[3]));
    const local = rel.add(new THREE.Vector3(...p.pos[sb]));
    c.crystal.copy(local.applyQuaternion(this.basisQuat(c))).add(c.feet);
  }

  /** The spirit light: glow, point lights (the nearest four with light on), particles. */
  private spirit(list: Caller[], dt: number, camera: THREE.Camera): void {
    const fx = this.fx;
    const cam = camera.position;
    const up = new THREE.Vector3();
    const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
    const want: { c: Caller; i: number; dist: number; light: number }[] = [];
    for (const c of list) {
      if (c.ust !== ALIVE && c.ust !== DOWN) { c.glow = 0; c.inlay = 0; continue; }
      const a = c.act;
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 2.2 + c.id);
      let glow = 0.25 + 0.15 * pulse, inlay = 0.05, light = 0.5 + 0.25 * pulse, dist = 2.5;
      // Step 13b: the new stone's soft flicker (the test page's 0.05 + 0.015 sin(2.1 t) sin(0.7 t), in the fire list's units).
      if (this.people) { const tt = this.time + c.id * 1.7; light = 10 * (0.05 + 0.015 * Math.sin(tt * 2.1) * Math.sin(tt * 0.7)); }
      up.copy(c.dir);
      const near = c.feet.distanceTo(cam) < 120;
      if (a) {
        const cue = boltCast(c) ? BOLT_CUE : spearCast(c) ? SPEAR_CUE : emberCast(c) ? EMBER_CUE : callCast(c) ? CALL_CUE : windCast(c) ? WIND_CUE : wardCast(c) ? WARD_CUE : mountainCast(c) ? MOUNTAIN_CUE : quakeCast(c) ? QUAKE_CUE : levelCast(c) ? LEVEL_CUE : riseCast(c) ? RISE_CUE : feverCast(c) ? FEVER_CUE : hungerCast(c) ? HUNGER_CUE : swarmCast(c) ? SWARM_CUE : veilCast(c) ? VEIL_CUE : tranceCast(c) ? TRANCE_CUE : drakeCast(c) ? DRAKE_CUE : warCast(c) ? WAR_CUE : hostCast(c) ? HOST_CUE : stepCast(c) ? STEP_CUE : gatherCast(c) ? GATHER_CUE : this.clip[a.name].cue ?? 0;
        const tc = a.t - cue;
        if (boltCast(c)) {
          // Spirit Bolt: spirit light gathers in her free hand as she reaches out, then a flash leaves it.
          const gather = smooth(0, cue, a.t), after = Math.exp(-Math.max(0, tc) / 0.25);
          glow = 0.4 + 1.2 * gather * (tc < 0 ? 1 : after);
          light = 1 + 6 * gather * (tc < 0 ? 1 : after) + 14 * Math.exp(-((tc / 0.08) ** 2));
          dist = 5;
          const L = SPELL_LOOKS[a.spell ?? -1] ?? {};
          const tint = lookColour(L.trailColour ?? '#33ffdb'), core = lookColour(L.coreColour ?? '#e6fff9');
          if (near && tc < 0) {
            // Motes spiralling into the palm, faster and brighter as the reach ends.
            const n = Math.ceil(dt * 160);
            for (let k = 0; k < n; k++) {
              const off = new THREE.Vector3(rnd(1), rnd(1), rnd(1)).normalize().multiplyScalar(0.35 + Math.random() * 0.3);
              const v = off.clone().multiplyScalar(-1 / 0.18).add(off.clone().cross(up).multiplyScalar(4));
              fx.spawn(c.palm.clone().add(off), v, 0.18, 0.05, -0.1, tint.clone().multiplyScalar(1.6), 0, 0);
            }
            fx.spawn(c.palm, new THREE.Vector3(), Math.max(0.03, dt * 1.5), 0.12 + 0.25 * gather, 0, core.clone().multiplyScalar(1.5 + 3 * gather), 0);
          }
          if (!a.fired && tc >= 0) {
            a.fired = true;
            if (near) {
              const dirTo = a.target ? a.target.clone().sub(c.palm).normalize() : c.head.clone();
              fx.spawn(c.palm, new THREE.Vector3(), 0.16, 0.5 * lookNum(L, 'releaseFlash'), 3, core.clone().multiplyScalar(4), 0);
              for (let k = 0; k < lookNum(L, 'releaseMotes'); k++)
                fx.spawn(c.palm, dirTo.clone().multiplyScalar(3 + Math.random() * 5).add(new THREE.Vector3(rnd(1.5), rnd(1.5), rnd(1.5))), 0.3 + Math.random() * 0.3, 0.04, 0.05, tint.clone().multiplyScalar(2), 3, 0);
              // A ring of light thrown off the hand, facing the throw.
              const e1 = new THREE.Vector3().crossVectors(dirTo, up).normalize(), e2 = new THREE.Vector3().crossVectors(e1, dirTo);
              for (let k = 0; k < 28; k++) {
                const ang = (k / 28) * Math.PI * 2;
                fx.spawn(c.palm, e1.clone().multiplyScalar(Math.cos(ang) * 3.5).addScaledVector(e2, Math.sin(ang) * 3.5).addScaledVector(dirTo, 1.5), 0.22, 0.07, -0.1, tint.clone().multiplyScalar(2.5), 6, 0);
              }
            }
          }
        } else if (emberCast(c)) {
          // Ember Rain: her staff whirls overhead in a ring of sparks and the bead glows, then she slams its
          // foot into the ground: a flash, embers thrown out along the ground, dust.
          const L = SPELL_LOOKS[SPELL_EMBERS];
          const hot = lookColour(L.hotColour), flame = lookColour(L.flameColour);
          const up2 = smooth(0, EMBER_RISE, a.t), after = Math.exp(-Math.max(0, tc) / 0.5);
          glow = 0.4 + 1.5 * up2 * (tc < 0 ? 1 : after);
          light = 1 + 6 * up2 * (tc < 0 ? 1 : after) + 25 * Math.exp(-((tc / 0.08) ** 2));
          dist = 7;
          if (near && tc < 0 && a.t > EMBER_WHIRL[0]) {
            // The whirl: the staff head sweeps round over her head, shedding sparks and flame that hang in its wake
            // (a ring of fire drawn by the staff itself).
            if (a.t < EMBER_WHIRL[1]) {
              const n = Math.ceil(dt * lookNum(L, 'castSparks') * 3);
              for (let k = 0; k < n; k++) {
                const p = c.crystal.clone().add(new THREE.Vector3(rnd(0.08), rnd(0.08), rnd(0.08)));
                fx.spawn(p, new THREE.Vector3(rnd(0.4), rnd(0.4), rnd(0.4)).addScaledVector(up, 0.4), 0.3 + Math.random() * 0.25, 0.07, -0.08, (Math.random() < 0.4 ? hot : flame).clone().multiplyScalar(2.4), 1.5, 0);
              }
              fx.spawn(c.crystal, new THREE.Vector3(), Math.max(0.04, dt * 2), 0.22, 0, flame.clone().multiplyScalar(1.6), 0);
            }
            // And sparks swirling up round her.
            const lf = new THREE.Vector3().crossVectors(up, c.head).normalize();
            if (Math.random() < dt * lookNum(L, 'castSparks')) {
              const ang = Math.random() * Math.PI * 2;
              const p = c.feet.clone().addScaledVector(lf, Math.cos(ang) * 0.8).addScaledVector(c.head, Math.sin(ang) * 0.8).addScaledVector(up, 0.2 + Math.random());
              const tan = lf.clone().multiplyScalar(-Math.sin(ang)).addScaledVector(c.head, Math.cos(ang));
              fx.spawn(p, tan.multiplyScalar(2).addScaledVector(up, 1.5), 0.8, 0.035, 0, flame.clone().multiplyScalar(2), 1.2, 0.5);
            }
          }
          if (!a.fired && tc >= 0) {
            a.fired = true;
            if (near) {
              const foot = c.feet.clone().addScaledVector(c.head, 0.4).addScaledVector(up, 0.15); // where the staff's foot strikes
              fx.spawn(foot, new THREE.Vector3(), 0.2, 0.5, 3, hot.clone().multiplyScalar(4), 0);
              const lf = new THREE.Vector3().crossVectors(up, c.head).normalize();
              const R0 = lookNum(L, 'slamRing');
              for (let k = 0; k < R0; k++) {
                const ang = (k / R0) * Math.PI * 2;
                const out = lf.clone().multiplyScalar(Math.cos(ang)).addScaledVector(c.head, Math.sin(ang));
                fx.spawn(foot, out.multiplyScalar(5 + Math.random() * 2).addScaledVector(up, 0.6), 0.6, 0.08, 0.1, (Math.random() < 0.3 ? hot : flame).clone().multiplyScalar(2), 2.5, -2);
              }
              for (let k = 0; k < 30; k++) fx.spawn(c.crystal, new THREE.Vector3(rnd(1), rnd(1), rnd(1)).normalize().multiplyScalar(3).addScaledVector(up, 3), 0.6 + Math.random() * 0.4, 0.04, -0.03, flame.clone().multiplyScalar(2.5), 1, -6);
            }
          }
        } else if (windCast(c)) {
          // Whirlwind: dust lifts at her feet and wind streaks curl round her as she spins; a gust leaves her hand.
          const L = SPELL_LOOKS[SPELL_WIND];
          const dust = lookColour(L.dustColour), streak = lookColour(L.streakColour);
          const spinning = smooth(WIND_SPIN[0] - 0.1, WIND_SPIN[0] + 0.1, a.t) * (1 - smooth(WIND_SPIN[1], WIND_SPIN[1] + 0.25, a.t));
          glow = 0.4 + 0.6 * spinning;
          light = 1 + 2 * spinning;
          if (near) {
            const lf = new THREE.Vector3().crossVectors(up, c.head).normalize();
            const n = Math.ceil(dt * lookNum(L, 'castStreaks') * spinning);
            for (let k = 0; k < n; k++) {
              const ang = Math.random() * Math.PI * 2, rr = 0.6 + Math.random() * 0.7, h = 0.1 + Math.random() * 1.6;
              const out = lf.clone().multiplyScalar(Math.cos(ang)).addScaledVector(c.head, Math.sin(ang));
              const tan = lf.clone().multiplyScalar(-Math.sin(ang)).addScaledVector(c.head, Math.cos(ang));
              fx.spawn(c.feet.clone().addScaledVector(out, rr).addScaledVector(up, h), tan.multiplyScalar(5 + Math.random() * 3).addScaledVector(up, 0.6), 0.35, 0.03, 0.05, streak.clone().multiplyScalar(0.9), 1.5, 0);
            }
            if (Math.random() < dt * lookNum(L, 'castDust') * spinning) {
              const ang = Math.random() * Math.PI * 2;
              const out = lf.clone().multiplyScalar(Math.cos(ang)).addScaledVector(c.head, Math.sin(ang));
              fx.spawn(c.feet.clone().addScaledVector(out, 0.5).addScaledVector(up, 0.1), out.multiplyScalar(1.5).addScaledVector(up, 0.5), 1.2, 0.3, 0.6, dust.clone(), 1.2, 0.2);
            }
            if (!a.fired && tc >= 0) {
              a.fired = true;
              const dirTo = a.target ? a.target.clone().sub(c.palm).normalize() : c.head.clone();
              for (let k = 0; k < 40; k++) fx.spawn(c.palm.clone(), dirTo.clone().multiplyScalar(8 + Math.random() * 6).add(new THREE.Vector3(rnd(1.5), rnd(1.5), rnd(1.5))), 0.45, 0.03, 0.1, streak.clone(), 2, 0);
            }
          }
        } else if (swarmCast(c)) {
          // Stinging Swarm: the bead smoulders a dull amber as she whirls it (the insects gather round it: swarmFx.ts),
          // a pulse as she thrusts and the ribbon leaves it.
          const L = SPELL_LOOKS[SPELL_SWARM];
          const amber = lookColour(L.beadColour);
          const stir = smooth(0.2, 0.6, a.t), after = Math.exp(-Math.max(0, tc) / 0.35);
          glow = 0.4 + 0.9 * stir * (tc < 0 ? 0.7 + 0.3 * Math.sin(a.t * 30) : after);
          light = 1 + 2 * stir * (tc < 0 ? 1 : after) + 6 * Math.exp(-((tc / 0.08) ** 2));
          dist = 4;
          if (near && stir > 0.1 && tc < 0 && Math.random() < dt * 10 * stir)
            fx.spawn(c.crystal.clone().add(new THREE.Vector3(rnd(0.15), rnd(0.15), rnd(0.15))), new THREE.Vector3(rnd(0.3), rnd(0.3), rnd(0.3)), 0.4, 0.03, 0, amber.clone().multiplyScalar(0.8), 1, 0);
          if (!a.fired && tc >= 0) a.fired = true;
        } else if (veilCast(c)) {
          // Mist Veil: the bead pales to silver as she gathers the mist, dims as she draws the hand down over her face,
          // and gives a soft pulse as she sends it (the mist itself: veilFx.ts).
          const L = SPELL_LOOKS[SPELL_VEIL];
          const on = smooth(0.1, 0.5, a.t), hush = smooth(0.6, 0.85, a.t) * (1 - smooth(0.9, VEIL_CUE, a.t));
          glow = 0.35 + lookNum(L, 'beadGlow') * on * (1 - 0.7 * hush) * (tc < 0 ? 1 : Math.exp(-tc / 0.5));
          light = 1 + 1.5 * on * (1 - hush) + 3 * Math.exp(-((tc / 0.12) ** 2));
          dist = 4;
          if (!a.fired && tc >= 0) a.fired = true;
        } else if (gatherCast(c)) {
          // Last Gathering: the bead swells all through the long call, blazes as everyone is torn away, then goes out.
          const L = SPELL_LOOKS[SPELL_GATHER];
          const up = smooth(0.4, 4.9, a.t) ** 1.6 * (1 - smooth(5.1, 5.9, a.t));
          glow = lookNum(L, 'beadGlow') * up * (0.92 + 0.08 * Math.sin(a.t * 17));
          light = 1 + 7 * up;
          dist = 5 + 5 * up;
          if (!a.fired && tc >= 0) a.fired = true;
        } else if (stepCast(c)) {
          // Spirit Step: the bead brightens as she draws the ring round, blazes as they go, and dies down where they land.
          const L = SPELL_LOOKS[SPELL_STEP];
          const up = smooth(0.2, 1.9, a.t) ** 1.5 * (1 - smooth(2.2, 2.9, a.t));
          glow = lookNum(L, 'beadGlow') * up;
          light = 1 + 4 * up;
          dist = 5 + 2 * up;
          if (!a.fired && tc >= 0) a.fired = true;
        } else if (hostCast(c)) {
          // Shadow Host: the bead goes out as she lowers her hands (her light sinks into the ground), then comes back
          // cold and swells as they rise.
          const L = SPELL_LOOKS[SPELL_HOST];
          const out = smooth(0.2, 0.9, a.t) * (1 - smooth(1.7, 2.2, a.t)), rise = smooth(1.8, 2.8, a.t) * (1 - smooth(2.9, 3.5, a.t));
          glow = 0.35 * (1 - out) + lookNum(L, 'beadGlow') * rise;
          light = (1 - out) + 3 * rise;
          dist = 5;
          if (!a.fired && tc >= 0) a.fired = true;
        } else if (warCast(c)) {
          // War Fever: the bead glows like a coal, flaring on each beat of her fist and blazing with the cry.
          const L = SPELL_LOOKS[SPELL_FEVER];
          const beats = WAR_BEATS.reduce((m, b) => m + (a.t > b ? Math.exp(-(a.t - b) / 0.14) : 0), 0);
          const cry = tc > 0 ? Math.exp(-tc / 0.45) : 0;
          glow = 0.35 + lookNum(L, 'beadGlow') * (0.4 * smooth(0, 0.3, a.t) * (tc < 0 ? 1 : cry) + 0.5 * beats + cry);
          light = 1 + 3 * beats + 7 * cry;
          dist = 8;
          if (!a.fired && tc >= 0) a.fired = true;
        } else if (drakeCast(c)) {
          // Night Drake: the bead goes cold as moonlight while she calls, sparks streaming up off it into the sky, and
          // flares as she sends the dragon (its own look: drakeFx.ts).
          const L = SPELL_LOOKS[SPELL_DRAKE];
          const on = smooth(0.2, 1.2, a.t), pale = lookColour(L.beadColour);
          glow = 0.35 + lookNum(L, 'beadGlow') * on * (tc < 0 ? 1 : Math.exp(-tc / 0.6));
          light = 1 + 4 * on * (tc < 0 ? 1 : Math.exp(-tc / 0.4)) + 6 * Math.exp(-((tc / 0.12) ** 2));
          dist = 7;
          if (near && tc < -0.3 && Math.random() < dt * 34 * on)
            fx.spawn(c.crystal.clone().add(new THREE.Vector3(rnd(0.12), rnd(0.12), rnd(0.12))), up.clone().multiplyScalar(4.5 + rnd(1)).add(new THREE.Vector3(rnd(0.5), rnd(0.5), rnd(0.5))), 0.9, 0.03, 0, pale.clone().multiplyScalar(1.3), 0.4, 0);
          if (!a.fired && tc >= 0) a.fired = true;
        } else if (tranceCast(c)) {
          // Trance Song: the bead turns violet as she draws breath, then swells and sinks with the song as it leaves
          // her (the strands of song: tranceFx.ts).
          const L = SPELL_LOOKS[SPELL_TRANCE];
          const on = smooth(0.1, 0.6, a.t), beat = 0.75 + 0.25 * Math.sin(a.t * 9);
          glow = 0.35 + lookNum(L, 'beadGlow') * on * beat * (tc < 0 ? 1 : Math.exp(-tc / 0.7));
          light = 1 + 4 * on * beat * (tc < 0 ? 1 : Math.exp(-tc / 0.5));
          dist = 6;
          if (!a.fired && tc >= 0) a.fired = true;
        } else if (hungerCast(c)) {
          // Sea's Hunger: the bead turns sea blue through the sweep; as she presses down, sea-blue drops fall from her
          // palm and the land under it starts to give (the bite itself: the rules' morph, hungerFx.ts).
          const L = SPELL_LOOKS[SPELL_HUNGER];
          const sea = lookColour(L.beadColour);
          const on = smooth(0.15, 0.6, a.t), press = smooth(HUNGER_CUE - 0.4, HUNGER_CUE, a.t);
          glow = 0.4 + lookNum(L, 'beadGlow') * on * (0.6 + 0.4 * press);
          light = 1 + 2 * on + 4 * press;
          dist = 5;
          if (near && press > 0.05 && Math.random() < dt * 24 * press)
            fx.spawn(c.palm.clone().add(new THREE.Vector3(rnd(0.05), rnd(0.05), rnd(0.05))), up.clone().multiplyScalar(-1.5 - Math.random()), 0.5, 0.025, 0, sea.clone().multiplyScalar(1.6), 0.2, -2);
          if (!a.fired && tc >= 0) a.fired = true;
        } else if (feverCast(c)) {
          // Wasting Fever: the bead turns a sickly yellow-green; a pinch of sickly dust smoulders in her cupped palm
          // as she draws breath, and blows off it toward the target at the cue (the cloud's flight: feverFx.ts).
          const L = SPELL_LOOKS[SPELL_SICK];
          const spore = lookColour(L.sporeColour);
          const hold = smooth(0.3, 0.6, a.t) * (tc < 0 ? 1 : Math.exp(-tc / 0.3));
          glow = 0.4 + lookNum(L, 'beadGlow') * smooth(0.2, 0.7, a.t) * (tc < 0 ? 1 : Math.exp(-tc / 0.8));
          light = 1 + 2 * hold;
          dist = 4;
          if (near && hold > 0.05 && Math.random() < dt * 30 * hold)
            fx.spawn(c.palm.clone().add(new THREE.Vector3(rnd(0.04), rnd(0.04), rnd(0.04))).addScaledVector(up, 0.03), up.clone().multiplyScalar(0.08 + Math.random() * 0.1), 0.5 + Math.random() * 0.4, 0.012, 0.01, spore.clone().multiplyScalar(lookNum(L, 'sporeGlow')), 0.5, 0.05);
          if (!a.fired && tc >= 0) a.fired = true;
        } else if (riseCast(c)) {
          // Rising Path: the bead glows earthy gold through the low sweep, brightest as she lifts the land; grit and
          // dust lift off the ground under the staff (the rising path itself: riseFx.ts).
          const L = SPELL_LOOKS[SPELL_BRIDGE];
          const gold = lookColour(L.beadColour);
          const on = smooth(0.2, 0.6, a.t), lift = smooth(RISE_CUE - 0.45, RISE_CUE, a.t);
          glow = 0.4 + lookNum(L, 'beadGlow') * on * (0.6 + 0.4 * lift);
          light = 1 + 3 * on + 3 * lift;
          dist = 5;
          if (near && Math.random() < dt * 16 * on) fx.spawn(c.feet.clone().addScaledVector(c.head, 0.6 + Math.random() * 0.4).add(new THREE.Vector3(rnd(0.5), rnd(0.5), rnd(0.5))).addScaledVector(up, 0.05), up.clone().multiplyScalar(0.4 + 0.8 * lift), 1 + Math.random(), 0.03, 0.01, gold.clone().multiplyScalar(0.9), 0.5, 0.1);
          if (!a.fired && tc >= 0) a.fired = true;
        } else if (levelCast(c)) {
          // Level Ground: the bead glows soft turquoise as she sweeps the staff level, brightest as she presses it
          // down; calm motes drift from it (the mist and the flowing ground: levelFx.ts).
          const L = SPELL_LOOKS[SPELL_LEVEL];
          const tq = lookColour(L.beadColour);
          const on = smooth(0.15, 0.5, a.t), press = smooth(LEVEL_CUE - 0.25, LEVEL_CUE, a.t);
          glow = 0.4 + lookNum(L, 'beadGlow') * on * (0.6 + 0.4 * press);
          light = 1 + 3 * on + 2 * press;
          dist = 5;
          if (near && Math.random() < dt * 14 * on) fx.spawn(c.crystal.clone().add(new THREE.Vector3(rnd(0.08), rnd(0.08), rnd(0.08))), new THREE.Vector3(rnd(0.15), rnd(0.15), rnd(0.15)).addScaledVector(up, 0.25), 1.4 + Math.random(), 0.035, 0.02, tq.clone().multiplyScalar(1.2), 0.6, 0.05);
          if (!a.fired && tc >= 0) a.fired = true;
        } else if (quakeCast(c)) {
          // Earthshake: the bead warms to amber as she raises the staff and flashes as its foot strikes; a ring of dust
          // and grit bursts from the impact (the waves and cracks: quakeFx.ts).
          const L = SPELL_LOOKS[SPELL_QUAKE];
          const amber = lookColour(L.amberColour);
          const raise = smooth(0.1, QUAKE_RAISE, a.t), after = Math.exp(-Math.max(0, tc) / 0.4);
          glow = 0.4 + lookNum(L, 'beadGlow') * raise * (tc < 0 ? 1 : after);
          light = 1 + 5 * raise * (tc < 0 ? 1 : after) + lookNum(L, 'slamLight') * Math.exp(-((tc / 0.08) ** 2));
          dist = 6;
          if (near && tc < 0) fx.spawn(c.crystal, new THREE.Vector3(), Math.max(0.035, dt * 1.6), 0.08 + 0.16 * raise, 0, amber.clone().multiplyScalar(1 + 1.6 * raise), 0);
          if (!a.fired && tc >= 0) {
            a.fired = true;
            if (near) {
              fx.spawn(c.crystal, new THREE.Vector3(), 0.2, 0.5, 2, amber.clone().multiplyScalar(3), 0);
              const foot = c.feet.clone().addScaledVector(c.head, 0.55);
              for (let k = 0; k < 30; k++) fx.spawn(foot.clone().addScaledVector(up, 0.1), new THREE.Vector3(rnd(3), rnd(3), rnd(3)).addScaledVector(up, 2 + Math.random() * 3), 0.6 + Math.random() * 0.4, 0.03, 0, amber.clone().multiplyScalar(1.4), 0.5, -9.8);
            }
          }
        } else if (mountainCast(c)) {
          // Fire Mountain: the bead burns deep red as she drives the staff down; when her palm meets the earth, red
          // light leaks from under it and grit jumps round it (the cracks toward the target: mountainFx.ts).
          const L = SPELL_LOOKS[SPELL_MOUNTAIN];
          const bead = lookColour(L.beadColour), hot = lookColour(L.hotColour);
          const burn = smooth(0.1, MOUNTAIN_DRIVE, a.t), after = Math.exp(-Math.max(0, tc) / 0.6);
          glow = 0.4 + lookNum(L, 'beadGlow') * burn * (tc < 0 ? 1 : after);
          light = 1 + 7 * burn * (tc < 0 ? 1 : after) + 20 * Math.exp(-(((a.t - MOUNTAIN_DRIVE) / 0.08) ** 2));
          dist = 6;
          if (near && tc < 0) {
            fx.spawn(c.crystal, new THREE.Vector3(), Math.max(0.035, dt * 1.6), 0.1 + 0.2 * burn, 0, bead.clone().multiplyScalar(1.2 + 2.2 * burn), 0);
            // The staff's foot strikes the ground: a jolt of grit and sparks round her feet.
            if (!a.fired && a.t >= MOUNTAIN_DRIVE) {
              a.fired = true;
              for (let k = 0; k < 24; k++) fx.spawn(c.feet.clone().addScaledVector(c.head, 0.4).addScaledVector(up, 0.1), new THREE.Vector3(rnd(2.5), rnd(2.5), rnd(2.5)).addScaledVector(up, 2 + Math.random() * 2), 0.5 + Math.random() * 0.3, 0.035, 0, bead.clone().multiplyScalar(2), 0.6, -9.8);
            }
            const press = smooth(MOUNTAIN_KNEEL - 0.15, MOUNTAIN_KNEEL + 0.2, a.t);
            if (press > 0) {
              if (Math.random() < dt * 30 * press) fx.spawn(c.palm.clone().addScaledVector(up, -0.05).add(new THREE.Vector3(rnd(0.25), rnd(0.25), rnd(0.25))), new THREE.Vector3(rnd(0.3), rnd(0.3), rnd(0.3)).addScaledVector(up, 0.6 + Math.random()), 0.5, 0.05, 0.02, (Math.random() < 0.3 ? hot : bead).clone().multiplyScalar(1.8), 1, 0.5);
              light += 6 * press;
            }
          }
        } else if (wardCast(c)) {
          // Spirit Ward: the bead glows pale cyan-white as she lifts the staff; threads of light spill from it along the
          // sweep's arc; a soft flash as the stone points at the target (the shimmer leaves it: wardFx.ts).
          const L = SPELL_LOOKS[SPELL_WARD];
          const pale = lookColour(L.paleColour), edge = lookColour(L.edgeColour);
          const lift = smooth(0.05, 0.35, a.t), after = Math.exp(-Math.max(0, tc) / 0.35);
          glow = 0.4 + lookNum(L, 'beadGlow') * lift * (tc < 0 ? 1 : after);
          light = 1 + 6 * lift * (tc < 0 ? 1 : after) + 12 * Math.exp(-((tc / 0.1) ** 2));
          dist = 5;
          if (near) {
            if (tc < 0) fx.spawn(c.crystal, new THREE.Vector3(), Math.max(0.035, dt * 1.6), 0.12 + 0.22 * lift, 0, pale.clone().multiplyScalar(1.4 + 2 * lift), 0);
            const sweep = smooth(0.4, 0.46, a.t) * (1 - smooth(cue + 0.05, cue + 0.2, a.t));
            const n = Math.ceil(dt * lookNum(L, 'threadRate') * sweep);
            for (let k = 0; k < n; k++)
              fx.spawn(c.crystal.clone().add(new THREE.Vector3(rnd(0.06), rnd(0.06), rnd(0.06))), new THREE.Vector3(rnd(0.15), rnd(0.15), rnd(0.15)).addScaledVector(up, -0.1), 0.5 + Math.random() * 0.4, 0.04, -0.02, (Math.random() < 0.4 ? edge : pale).clone().multiplyScalar(1.8), 1.2, -0.3);
            if (!a.fired && tc >= 0) {
              a.fired = true;
              fx.spawn(c.crystal, new THREE.Vector3(), 0.18, 0.45, 2, pale.clone().multiplyScalar(3), 0);
            }
          }
        } else if (callCast(c)) {
          // Call of Kin: soft golden light rises from her feet and the bead pulses warm white while her arms open;
          // light gathers to her free hand as she draws it to her chest; a warm flash as it opens out (the orb).
          const L = SPELL_LOOKS[SPELL_CALL];
          const gold = lookColour(L.goldColour), warm = lookColour(L.warmColour);
          const open = smooth(0.1, 0.45, a.t), after = Math.exp(-Math.max(0, tc) / 0.4);
          const pulse2 = 0.5 + 0.5 * Math.sin(a.t * 9);
          glow = 0.4 + (0.8 + 0.6 * pulse2) * open * (tc < 0 ? 1 : after);
          light = 1 + 5 * open * (tc < 0 ? 1 : after) + 16 * Math.exp(-((tc / 0.1) ** 2));
          dist = 6;
          if (near && tc < 0.3) {
            const lf = new THREE.Vector3().crossVectors(up, c.head).normalize();
            // Rising light round her feet.
            const n = Math.ceil(dt * lookNum(L, 'riseRate') * open);
            for (let k = 0; k < n; k++) {
              const ang = Math.random() * Math.PI * 2, rr = 0.2 + Math.random() * 0.6;
              const p = c.feet.clone().addScaledVector(lf, Math.cos(ang) * rr).addScaledVector(c.head, Math.sin(ang) * rr).addScaledVector(up, 0.05);
              fx.spawn(p, up.clone().multiplyScalar(0.6 + Math.random() * 0.8), 1.2 + Math.random() * 0.6, 0.05, 0.02, gold.clone().multiplyScalar(1.6), 0.4, 0.2);
            }
            // A ring of drifting motes spreading out round her.
            if (tc < 0 && Math.random() < dt * lookNum(L, 'ringRate') * open) {
              const ang = Math.random() * Math.PI * 2;
              const out = lf.clone().multiplyScalar(Math.cos(ang)).addScaledVector(c.head, Math.sin(ang));
              fx.spawn(c.feet.clone().addScaledVector(out, 0.6).addScaledVector(up, 0.3 + Math.random() * 0.6), out.multiplyScalar(1.4).addScaledVector(up, 0.15), 2.0, 0.045, 0.03, warm.clone().multiplyScalar(1.4), 0.3, 0);
            }
            // Light drawn in to her free hand as she brings it to her chest.
            const draw = smooth(0.6, 1.0, a.t) * (tc < 0 ? 1 : 0);
            if (draw > 0) {
              const m = Math.ceil(dt * 120 * draw);
              for (let k = 0; k < m; k++) {
                const off = new THREE.Vector3(rnd(1), rnd(1), rnd(1)).normalize().multiplyScalar(0.5 + Math.random() * 0.4);
                fx.spawn(c.palm.clone().add(off), off.clone().multiplyScalar(-1 / 0.35), 0.35, 0.04, -0.05, gold.clone().multiplyScalar(1.8), 0, 0);
              }
              fx.spawn(c.palm, new THREE.Vector3(), Math.max(0.03, dt * 1.5), 0.08 + 0.18 * draw, 0, warm.clone().multiplyScalar(1.4 + 2 * draw), 0);
            }
          }
          if (!a.fired && tc >= 0) {
            a.fired = true;
            if (near) {
              fx.spawn(c.palm, new THREE.Vector3(), 0.25, 0.45, 2, warm.clone().multiplyScalar(3), 0);
              for (let k = 0; k < 24; k++) fx.spawn(c.palm, new THREE.Vector3(rnd(1), rnd(1), rnd(1)).normalize().multiplyScalar(1.2 + Math.random()), 0.8, 0.04, 0, gold.clone().multiplyScalar(2), 1.5, 0.3);
            }
          }
        } else if (spearCast(c)) {
          // Sky Spear: the staff bead flares cyan-white as the staff goes up; crackling motes at the tip.
          const L = SPELL_LOOKS[SPELL_SPEAR];
          const flare = lookNum(L, 'tattooFlare');
          const up2 = smooth(0, 0.3, a.t), after = Math.exp(-Math.max(0, tc) / 0.35);
          glow = 0.5 + 3 * flare * up2 * (tc < 0 ? 1 : after) + 4 * Math.exp(-((tc / 0.06) ** 2));
          inlay = flare * up2 * (tc < 0 ? 1 : 0.3 + 0.7 * after);
          light = 2 + 10 * up2 * (tc < 0 ? 1 : after) + 30 * Math.exp(-((tc / 0.06) ** 2));
          dist = 7;
          const core = lookColour(L.coreColour), tint = lookColour(L.glowColour);
          if (near && tc < 0.2 && Math.random() < dt * 50 * up2) {
            const off = new THREE.Vector3(rnd(1), rnd(1), rnd(1)).normalize().multiplyScalar(0.15 + Math.random() * 0.25);
            fx.spawn(c.crystal.clone().add(off), off.clone().multiplyScalar(4).addScaledVector(up, 1.5), 0.15, 0.04, 0, (Math.random() < 0.5 ? core : tint).clone().multiplyScalar(2.5), 3, 0);
          }
          if (!a.fired && tc >= 0) {
            a.fired = true;
            if (near) fx.spawn(c.crystal, new THREE.Vector3(), 0.2, 0.4, 2.5, core.clone().multiplyScalar(5), 0);
          }
        } else if (a.name === 'cast-small') {
          const gather = smooth(0.1, cue, a.t), after = Math.exp(-Math.max(0, tc) / 0.5);
          glow = 0.4 + 2.2 * gather * (tc < 0 ? 1 : after) + 1.5 * Math.exp(-((tc / 0.08) ** 2));
          light = 1 + 9 * gather * (tc < 0 ? 1 : after) + 8 * Math.exp(-((tc / 0.1) ** 2));
          dist = 4;
          inlay = 0.3 * gather;
          if (near && a.t < cue + 0.8 && Math.random() < dt * 40) {
            const ang = Math.random() * Math.PI * 2;
            const off = new THREE.Vector3(rnd(1), rnd(1), rnd(1)).cross(up).normalize().multiplyScalar(0.12 + Math.random() * 0.1);
            fx.spawn(c.crystal.clone().add(off), off.clone().cross(up).multiplyScalar(2.5 + ang * 0).addScaledVector(up, 0.15), 1.2, 0.07, 0.12, SPIRIT.clone().multiplyScalar(0.35), 1.5, 0.05);
          }
          if (!a.fired && tc >= 0) {
            a.fired = true;
            const dirTo = a.target ? a.target.clone().sub(c.crystal).normalize() : c.head.clone();
            // A spell with its own look (src/render/spellLooks.ts) sets the release's motes, flash and colour.
            const look = a.spell !== undefined ? SPELL_LOOKS[a.spell] : undefined;
            const n = look ? lookNum(look, 'releaseMotes') : 30;
            const col = look ? lookColour(look.trailColour).clone().multiplyScalar(0.8) : SPIRIT.clone().multiplyScalar(0.8);
            for (let k = 0; k < n; k++) fx.spawn(c.crystal, dirTo.clone().multiplyScalar(1.5 + Math.random() * 2).add(new THREE.Vector3(rnd(0.6), rnd(0.6), rnd(0.6))), 0.8 + Math.random() * 0.5, 0.05, 0.1, col, 2.5, 0.2);
            if (look && lookNum(look, 'releaseFlash') > 0) fx.spawn(c.crystal, new THREE.Vector3(), 0.18, 0.3 * lookNum(look, 'releaseFlash'), 1.2, lookColour(look.coreColour).clone().multiplyScalar(2 * lookNum(look, 'releaseFlash')), 0);
          }
        } else if (a.name === 'cast-big' || a.name === 'appear') {
          const big = a.name === 'cast-big';
          const gather = big ? smooth(0.2, cue, a.t) : 1;
          const after = Math.exp(-Math.max(0, tc) / (big ? 0.9 : 0.7));
          const flash = Math.exp(-((tc / 0.12) ** 2));
          glow = 0.5 + 3.5 * gather * (tc < 0 ? 1 : after) + 4 * flash;
          inlay = (big ? 0.3 + 1.2 * gather : 1.5) * (tc < 0 ? 1 : 0.3 + 0.7 * after);
          light = 3 + 18 * gather * (tc < 0 ? 1 : after) + 22 * flash;
          dist = big ? 10 : 8;
          if (near && Math.random() < dt * (big ? 50 * gather : 0)) {
            // Glowing smoke rising from the crystal, embers among it.
            fx.spawn(c.crystal, up.clone().multiplyScalar(1.2 + Math.random()).add(new THREE.Vector3(rnd(0.3), rnd(0.3), rnd(0.3))), 1.6, 0.1, 0.22, SPIRIT.clone().multiplyScalar(0.1), 0.6, 0.4);
            if (Math.random() < 0.5) fx.spawn(c.crystal, up.clone().multiplyScalar(2 + Math.random() * 2).add(new THREE.Vector3(rnd(0.8), rnd(0.8), rnd(0.8))), 1.5 + Math.random(), 0.025, 0, SPIRIT.clone().multiplyScalar(2.5), 0.8, 0.3);
          }
          if (!a.fired && tc >= 0) {
            a.fired = true;
            if (near) {
              // The release: a bright flash (blooms), a column of light and smoke, a ring along the ground.
              fx.spawn(c.crystal, new THREE.Vector3(), 0.3, 0.4, 1.4, SPIRIT.clone().multiplyScalar(5), 0);
              const base = big ? c.crystal : c.feet.clone().addScaledVector(up, 0.1);
              for (let k = 0; k < (big ? 80 : 60); k++) fx.spawn(base, up.clone().multiplyScalar(2 + Math.random() * 5).add(new THREE.Vector3(rnd(1.2), rnd(1.2), rnd(1.2))), 1.5 + Math.random() * 1.5, 0.02 + Math.random() * 0.05, 0.03, SPIRIT.clone().multiplyScalar(big ? 1.4 : 1.8), 1.2, 0.5);
              const lf = new THREE.Vector3().crossVectors(up, c.head);
              for (let k = 0; k < 48; k++) {
                const ang = (k / 48) * Math.PI * 2;
                const out = lf.clone().multiplyScalar(Math.cos(ang)).addScaledVector(c.head, Math.sin(ang));
                fx.spawn(c.feet.clone().addScaledVector(up, 0.15), out.multiplyScalar(big ? 6 : 4), 0.9, 0.25, 0.5, SPIRIT.clone().multiplyScalar(0.5), 2.5, 0);
              }
            }
          }
        } else if (a.name === 'channel') {
          glow = 1.4 + 0.4 * Math.sin(a.t * 5);
          light = 6 + 2 * Math.sin(a.t * 5);
          dist = 5;
          inlay = 0.5;
          if (near && Math.random() < dt * 25) {
            const off = new THREE.Vector3(rnd(1), rnd(1), rnd(1)).normalize().multiplyScalar(0.25);
            fx.spawn(c.crystal.clone().add(off), off.clone().multiplyScalar(-2.5).addScaledVector(up, 0.2), 0.5, 0.04, 0.02, SPIRIT.clone().multiplyScalar(1.2), 1, 0);
          }
        } else if (a.name === 'prayer') {
          glow = 0.8 + 0.3 * pulse; light = 2.5; dist = 4; inlay = 0.4;
        }
      }
      // Idle motes: tiny, drifting up.
      if (near && Math.random() < dt * 3) fx.spawn(c.crystal.clone().add(new THREE.Vector3(rnd(0.05), rnd(0.05), rnd(0.05))), up.clone().multiplyScalar(0.12).add(new THREE.Vector3(rnd(0.05), rnd(0.05), rnd(0.05))), 2.5, 0.012, 0, SPIRIT.clone().multiplyScalar(1.5), 0.3, 0.02);
      c.glow += (glow - c.glow) * Math.min(1, dt * 12);
      c.inlay += (inlay - c.inlay) * Math.min(1, dt * 8);
      c.light += (light - c.light) * Math.min(1, dt * 14);
      want.push({ c, i: 0, dist: Math.max(dist, 2.5), light: c.light * c.fade });
    }
    // The lights go to the callers nearest the camera.
    want.sort((x, y) => x.c.feet.distanceTo(cam) - y.c.feet.distanceTo(cam));
    // Step 8: her light joins the shared fire light list (no point lights of her own any more).
    this.spiritLights.length = 0;
    for (const w of want) {
      if (w.light <= 0.001) continue;
      const p = w.c.crystal.clone().addScaledVector(w.c.dir, 0.15);
      const k = w.light;
      // (Mist Veil: a pale light, half as strong, so the mist round her stays the colour of mist.)
      const tone = veilCast(w.c) ? VEIL_LIGHT : tranceCast(w.c) ? TRANCE_LIGHT : drakeCast(w.c) ? DRAKE_LIGHT : warCast(w.c) ? WAR_LIGHT : hostCast(w.c) ? HOST_LIGHT : stepCast(w.c) ? STEP_LIGHT : gatherCast(w.c) ? GATHER_LIGHT : this.people ? this.auraTone.copy(SPIRIT).lerp(AURA_LIGHT[(this.tribeOf.get(w.c.id) ?? w.c.tribe) & 3], 0.7).multiplyScalar(0.55) : SPIRIT;
      this.spiritLights.push({ x: p.x, y: p.y, z: p.z, r: tone.r * k, g: tone.g * k, b: tone.b * k, range: w.dist, flicker: 0.08, seed: w.c.id * 0.37 });
    }
    this.lights.forEach((l, i) => {
      const w = want[i];
      if (!w) { l.intensity = 0; return; }
      l.position.copy(w.c.crystal).addScaledVector(w.c.dir, 0.15);
      l.intensity = w.light;
      l.distance = w.dist;
    });
  }

  /** Screen positions of the callers (for selection). */
  /** Step 14a: selection rings for the selected Spiritcallers (a little wider than a Kin's: she is taller). */
  rings(selected: ReadonlySet<number>): { feet: THREE.Vector3; dir: THREE.Vector3; tribe: number; scale: number }[] {
    const out: { feet: THREE.Vector3; dir: THREE.Vector3; tribe: number; scale: number }[] = [];
    for (const c of this.callers.values()) if (selected.has(c.id)) out.push({ feet: c.feet, dir: c.dir, tribe: this.tribeOf.get(c.id) ?? c.tribe, scale: 1.5 });
    return out;
  }

  screenPositions(camera: THREE.Camera, w: number, h: number): { id: number; x: number; y: number; feet: number[]; ph: number }[] {
    const out: { id: number; x: number; y: number; feet: number[]; ph: number }[] = [];
    for (const c of this.callers.values()) {
      if (c.id < 0 || this.hidden.has(c.id)) continue;
      const p = c.feet.clone().addScaledVector(c.dir, 0.9 * (this.people ? SPIRIT_SCALE : 1)).project(camera);
      if (p.z > 1) continue;
      const t = c.feet.clone().addScaledVector(c.dir, this.people ? 1.8 * SPIRIT_SCALE : 1.8).project(camera);
      const ph = 2 * Math.hypot((t.x - p.x) * 0.5 * w, (t.y - p.y) * 0.5 * h);
      out.push({ id: c.id, x: (p.x * 0.5 + 0.5) * w, y: (-p.y * 0.5 + 0.5) * h, feet: c.feet.toArray(), ph });
    }
    return out;
  }
  /** Step 11a: where her health bar goes (world, over the headdress), or null when not drawn. */
  headOf(id: number, out: THREE.Vector3): THREE.Vector3 | null {
    const c = this.callers.get(id);
    if (!c || c.id < 0) return null;
    return out.copy(c.feet).addScaledVector(c.dir, this.people ? SPIRIT_TOP + 0.2 : 2.3);
  }
  /** For tools: where a caller is and what she does. */
  info(id: number): { feet: number[]; head: number[]; dir: number[]; crystal: number[]; act: string | null; glow: number; light: number; tribe: number } | null {
    const c = this.callers.get(id);
    if (!c) return null;
    return { feet: c.feet.toArray(), head: c.head.toArray(), dir: c.dir.toArray(), crystal: c.crystal.toArray(), act: c.act?.name ?? null, glow: c.glow, light: c.light, tribe: this.tribeOf.get(id) ?? c.tribe };
  }
  /** The clip list and the light colour (tests and tools). */
  get clipNames(): string[] { return this.manifest.clips.map((c) => c.name); }
  /** A gait clip's natural speed (m/s; animation viewer). */
  clipSpeed(name: string): number { return this.clip[name]?.speed ?? 0; }
}

void clamp; void min; void vec4;

// ---------------------------------------------------------------- Spirit Bolt's cast (Elliott 2026-12-17)
/** Seconds: her reach peaks and the bolts leave her hand (the rules' cast: 2 ticks); the jab's peak in the punch
 *  clip; and how long the act lasts before she comes back to her stance. */
const BOLT_CUE = 0.2;
const BOLT_REACH = 0.27;
const BOLT_ACT = 0.6;
// ---------------------------------------------------------------- Sky Spear's cast (step 27)
/** The lift clip's rise to overhead (frames 24-44 at 30 fps: from 0.8 s, 0.67 s long), played at SPEAR_RATE so her
 *  staff is up in 0.3 s; the strike (the rules' 6-tick cast) and how long she stays up before coming back. */
const SPEAR_FROM = 0.8;
const SPEAR_UP = 0.67;
const SPEAR_RATE = 2.2;
const SPEAR_CUE = 0.6;
const SPEAR_ACT = 1.15;
/** Ember Rain's cast (step 27c): her own clip 'spirit-ember' (made in the people repo, tools/spells/ember.mjs): the
 *  staff swung up and whirled round over her head (EMBER_WHIRL), then driven down into the ground at EMBER_CUE (the
 *  clip's slam, just before the rules' 10-tick cast lands). */
const EMBER_RISE = 0.25;
const EMBER_WHIRL: readonly [number, number] = [0.24, 0.8];
const EMBER_CUE = 0.93;
const EMBER_ACT = 1.5;
function emberCast(c: Caller): boolean {
  return c.act?.name === 'cast-big' && c.act.spell === SPELL_EMBERS;
}
function spearCast(c: Caller): boolean {
  return c.act?.name === 'cast-small' && c.act.spell === SPELL_SPEAR;
}

/** Whether she is casting a Spirit Bolt (the swift free-hand cast). */
/** Call of Kin's cast (step 28): her own clip 'spirit-call' (tools/spells/call.mjs in the people repo): arms wide,
 *  drawn to her chest, the free hand opened forward at CALL_CUE (the rules' orb leaves on the 12th tick). */
const CALL_CUE = 1.15;
const CALL_ACT = 1.7;
/** Whirlwind's cast (step 29): her own clip 'spirit-wind' (tools/spells/wind.mjs): staff planted, one spin on the spot
 *  (turned here, WIND_SPIN s), the free arm coiled and flung at the target at WIND_CUE. */
const WIND_SPIN: readonly [number, number] = [0.15, 0.75];
const WIND_CUE = 1.0;
const WIND_ACT = 1.4;
function windSpin(t: number): number {
  return Math.PI * 2 * smooth(WIND_SPIN[0], WIND_SPIN[1], t);
}
/** Spirit Ward's cast (step 30): her own clip 'spirit-ward' (tools/spells/ward.mjs): the staff lifted crosswise above
 *  her head in both hands, then swept down and out in a wide arc, the stone pointed at the target at WARD_CUE (the rules
 *  land the ward on the 9th tick, as the shimmer from her staff reaches it). */
const WARD_CUE = 0.6;
const WARD_ACT = 1.15;
/** Fire Mountain's cast (step 31): her own clip 'spirit-mountain' (tools/spells/mountain.mjs): the staff driven into the
 *  ground (MOUNTAIN_DRIVE), down on one knee with her free palm pressed to the earth (MOUNTAIN_KNEEL), holding while the
 *  ground answers; the rules raise the mountain on the 25th tick (MOUNTAIN_CUE). */
const MOUNTAIN_DRIVE = 0.6;
const MOUNTAIN_KNEEL = 1.2;
const MOUNTAIN_CUE = 2.5;
const MOUNTAIN_ACT = 2.6;
/** Earthshake's cast (step 32): her own clip 'spirit-quake' (tools/spells/quake.mjs): the staff raised high in both
 *  hands (QUAKE_RAISE), slammed down hard at QUAKE_CUE into a deep wide stance (the rules' first wave lands then). */
const QUAKE_RAISE = 0.6;
const QUAKE_CUE = 1.4;
const QUAKE_ACT = 1.9;
/** Sea's Hunger's cast (step 60): her own clip 'spirit-hunger' (people repo tools/spells/hunger.mjs): the staff swept
 *  low across from her right to her left, the free hand up to her chest palm down, then pressed slowly down as she
 *  sinks into her knees (HUNGER_CUE); the rules' land starts to sink as the cast ends (castTicks 14). */
const HUNGER_CUE = 1.3;
const HUNGER_ACT = 1.9;
function hungerCast(c: Caller): boolean {
  return c.act?.spell === SPELL_HUNGER && (c.act.name === 'cast-big' || c.act.name === 'cast-small');
}
/** Stinging Swarm's cast (step 61): her own clip 'spirit-swarm' (people repo tools/spells/swarm.mjs): the staff lifted
 *  high and whirled round twice (the insects gather round the bead), then thrust hard at the target (SWARM_CUE); the
 *  ribbon flies from the bead and the rules' cloud lands as the cast ends (castTicks 16). */
const SWARM_CUE = 1.15;
const SWARM_ACT = 1.6;
function swarmCast(c: Caller): boolean {
  return c.act?.spell === SPELL_SWARM && (c.act.name === 'cast-big' || c.act.name === 'cast-small');
}
/** Mist Veil's cast (step 159): her own clip 'spirit-veil' (people repo tools/spells/veil.mjs): the free hand gathers low
 *  at her side, draws down before her bowed face, then sends the mist out along the ground (VEIL_CUE); it reaches the
 *  target as the rules' cast ends (castTicks 15). */
const VEIL_CUE = 1.05;
const VEIL_ACT = 1.9;
const VEIL_LIGHT = new THREE.Color(0.38, 0.47, 0.5);
/** Her own face goes into the mist behind the hand she draws down, and comes back as she sends it (0..1). */
const faceVeil = (t: number): number => smooth(0.5, 0.82, t) * (1 - smooth(1.02, 1.5, t));
function veilCast(c: Caller): boolean {
  return c.act?.spell === SPELL_VEIL && (c.act.name === 'cast-big' || c.act.name === 'cast-small');
}
/** Last Gathering's cast (step 167): her own clip 'spirit-gather' (people repo tools/spells/gather.mjs): staff and
 *  free hand lift slowly together, straining, head back, and at the end (GATHER_CUE) both come down hard, the staff's
 *  foot into the ground; everyone goes as the rules' cast ends (castTicks). */
const GATHER_CUE = 5;
const GATHER_ACT = 6;
const GATHER_LIGHT = new THREE.Color(1, 0.62, 0.28);
function gatherCast(c: Caller): boolean {
  return c.act?.spell === SPELL_GATHER && (c.act.name === 'cast-big' || c.act.name === 'cast-small');
}
/** Spirit Step's cast (step 166): her own clip 'spirit-step' (people repo tools/spells/step.mjs): she sweeps her free
 *  arm wide and round, drawing everyone in, then both arms fly up; they go as the rules' cast ends (castTicks), and she
 *  lowers them where they land. */
const STEP_CUE = 1.5;
const STEP_ACT = 3;
const STEP_LIGHT = new THREE.Color(0.35, 1, 0.92);
function stepCast(c: Caller): boolean {
  return c.act?.spell === SPELL_STEP && (c.act.name === 'cast-big' || c.act.name === 'cast-small');
}
/** Shadow Host's cast (step 165): her own clip 'spirit-host' (people repo tools/spells/host.mjs): she bends and presses
 *  the dark into the ground with both hands low, then draws it slowly up, arms rising (from HOST_CUE); they stand as the
 *  rules' cast ends (castTicks). */
const HOST_CUE = 1.9;
const HOST_ACT = 3.6;
const HOST_LIGHT = new THREE.Color(0.45, 0.52, 1);
function hostCast(c: Caller): boolean {
  return c.act?.spell === SPELL_HOST && (c.act.name === 'cast-big' || c.act.name === 'cast-small');
}
/** War Fever's cast (step 164): her own clip 'spirit-war' (people repo tools/spells/war.mjs): her fist beats her chest
 *  twice (WAR_BEATS), then is flung up and forward with her war cry (WAR_CUE); it reaches the target as the rules' cast
 *  ends (castTicks). */
const WAR_CUE = 1.05;
const WAR_ACT = 2.0;
const WAR_LIGHT = new THREE.Color(1, 0.28, 0.08);
/** Her own war paint: it draws itself on from the first beat, and goes out after her cry. */
const warFace = (t: number): number => (t < WAR_BEATS[0] ? 0 : t < WAR_CUE ? 1.01 + 0.49 * ((t - WAR_BEATS[0]) / (WAR_CUE - WAR_BEATS[0])) : 1.5 + 0.5 * smooth(1.3, WAR_ACT, t));
function warCast(c: Caller): boolean {
  return c.act?.spell === SPELL_FEVER && (c.act.name === 'cast-big' || c.act.name === 'cast-small');
}
/** Night Drake's cast (step 170): her own clip 'spirit-raptor' (people repo tools/spells/raptor.mjs): open hand raised to the
 *  sky while she calls, then swept down to point out the prey (DRAKE_CUE); the dragon is over the target as the
 *  rules' cast ends (castTicks). */
const DRAKE_CUE = 2.0;
const DRAKE_ACT = 3.3;
const DRAKE_LIGHT = new THREE.Color(0.4, 0.55, 1);
function drakeCast(c: Caller): boolean {
  return c.act?.spell === SPELL_DRAKE && (c.act.name === 'cast-big' || c.act.name === 'cast-small');
}
/** Trance Song's cast (step 162): her own clip 'spirit-trance' (people repo tools/spells/trance.mjs): a breath with her
 *  hand on her chest, the hand rises past her lips as she sings, then opens out at the target (TRANCE_CUE) in a slow wave;
 *  the song reaches it as the rules' cast ends (castTicks). */
const TRANCE_CUE = 1.2;
const TRANCE_ACT = 2.2;
const TRANCE_LIGHT = new THREE.Color(0.55, 0.32, 1);
function tranceCast(c: Caller): boolean {
  return c.act?.spell === SPELL_TRANCE && (c.act.name === 'cast-big' || c.act.name === 'cast-small');
}
/** Wasting Fever's cast (step 59): her own clip 'spirit-fever' (people repo tools/spells/fever.mjs): the free hand up
 *  to her chin, cupped, a slow breath, then she leans in and blows across the palm (FEVER_CUE); the cloud flies on to
 *  land as the rules' cast ends (castTicks). */
const FEVER_CUE = 0.9;
const FEVER_ACT = 1.8;
function feverCast(c: Caller): boolean {
  return c.act?.spell === SPELL_SICK && (c.act.name === 'cast-big' || c.act.name === 'cast-small');
}
/** Rising Path's cast (step 48): her own clip 'spirit-rise' (tools/spells/rise.mjs): a crouch, the staff swept low
 *  across, then lifted slowly to her chest as she stands, pulling the land up (the rules' path starts to rise then). */
const RISE_CUE = 1.5;
const RISE_ACT = 1.9;
function riseCast(c: Caller): boolean {
  return c.act?.spell === SPELL_BRIDGE && (c.act.name === 'cast-big' || c.act.name === 'cast-small');
}
/** Level Ground's cast (step 47): her own clip 'spirit-level' (tools/spells/level.mjs): the staff held level across
 *  her body, swept slowly side to side, pressed down flat at LEVEL_CUE (the rules' ground starts to flow then). */
const LEVEL_CUE = 1.2;
const LEVEL_ACT = 1.6;
/** From her staff's stone to its foot, m. */
const STAFF_M = 1.9;
function levelCast(c: Caller): boolean {
  return c.act?.spell === SPELL_LEVEL && (c.act.name === 'cast-big' || c.act.name === 'cast-small');
}
function quakeCast(c: Caller): boolean {
  return c.act?.name === 'cast-big' && c.act.spell === SPELL_QUAKE;
}
function mountainCast(c: Caller): boolean {
  return c.act?.name === 'cast-big' && c.act.spell === SPELL_MOUNTAIN;
}
function wardCast(c: Caller): boolean {
  return c.act?.name === 'cast-small' && c.act.spell === SPELL_WARD;
}
function windCast(c: Caller): boolean {
  return c.act?.name === 'cast-big' && c.act.spell === SPELL_WIND;
}
function callCast(c: Caller): boolean {
  return c.act?.name === 'cast-small' && c.act.spell === SPELL_CALL;
}
function boltCast(c: Caller): boolean {
  return c.act?.name === 'cast-small' && c.act.spell === SPELL_BOLT;
}
