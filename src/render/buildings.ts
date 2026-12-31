import * as THREE from 'three/webgpu';
import { KeptTextureLoader } from './keptTexture';
import * as tsl from 'three/tsl';
import { FAR_FX } from './farFx';
import type { TerrainTextures } from './terrainTextures';
import { buildHutModels, FINISHED_P, hutDraws, KIND, KL, LODS, MODEL, type HutModel, type KitGeometry } from './hutKit';
import { takeShape } from './shapesAhead';
import { CUTOUT_LAYER, gustAt, uWind } from './trees';
import { dusted, wetColour, wetRough } from './weather';
import { FIRE_SHADOW_LAYER, type FireSource } from './fireLight';
import { isLookout, isStore, STOREHOUSE } from '../sim/buildings';
import type { CampfireSpot } from './campfireFx';
import { seaTime } from './sea';
import { R } from './terrainMath';
import { outlineMask } from './post';
import { LODGE_DOOR_TOP, stretchY } from './hutFrame';
import { SIGN_ATLAS } from './tribeSigns';
import { TRIBE_ARTS, TRIBE_ATLAS } from './tribeArt';
import { TRIBE_HUTS } from './tribeHut';
import { buildTribeModels, DRESSED_MODELS, DRESSED_TRIBES, TRIBE_BUILDINGS } from './tribeDress';
import { fixedArray, uniform } from './sharedUniforms';
import { bend, FALLS, FOOT_M, newRaze, RAZE_STAGES, stepRaze, strike, SWAY_S, CRASH_S, type Raze } from './razing';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
// The TSL typings fight mixed float/vector maths; this file uses them untyped, like the other render files' nodes.
const {
  abs, atan, attribute, cameraPosition, clamp, cos, cross, dot, float, floor, Fn, fract, int, interleavedGradientNoise, length, max, mix,
  normalize, screenCoordinate, sin, smoothstep, step, texture, transformNormalToView,
  varying, vec2, vec3, vec4,
} = tsl as any;

/**
 * The four tribe dyes from the style bible: Bison madder red, Lion indigo, Serpent malachite, Owl saffron. Step 108:
 * brighter and purer (they were '#9e2f24', '#2f4a7a', '#2e7a4f', '#d9a21b'), near the map markers' colours, so a tribe
 * shows at a glance.
 */
export const TRIBE_DYES = ['#bf3020', '#2d5dba', '#218c47', '#ecaa10'] as const;
/** Step 108: lantern and torch light tinted with the tribe's colour (linear; still firelight, so the night stays warm). */
export const TRIBE_LIGHT: readonly (readonly [number, number, number])[] = [[1.0, 0.27, 0.1], [0.3, 0.44, 1.0], [0.34, 0.85, 0.24], [1.0, 0.68, 0.12]];
export { TRIBE_NAMES } from '../sim/matchOptions';

/** Camera distances (m) where each detail level hands over to the next; cross-faded over +-8 %. */
export const LOD_DIST = [32, 75, 170] as const;
const LOD_BAND = 0.08;
/** Instances per batch. */
const CAP = 160;
/**
 * Layer seen only by the sun's shadow cascades: each Hut casts its shadow from a cheaper stand-in (detail level 2)
 * instead of its detailed model (main.ts adds this layer to the cascade cameras).
 */
export const SHADOW_LAYER = 2;

/**
 * What the renderer needs to draw one Hut, from the rules (or the building viewer). Progress here is the rules'
 * progress of the current size, 0..1; the view eases what it shows towards it, so parts settle in one by one.
 */
export interface HutTarget {
  key: number;
  /** Step 8: building type (0 Hut, 1 Campfire, 2 Spirit Circle; the rules' BUILDING_TYPE). Missing = Hut. */
  type?: number;
  /** Footprint centre (unit direction), the door's direction (unit, tangent) and the plot's level (m). */
  dir: readonly number[];
  fwd: readonly number[];
  levelM: number;
  /** Its own upright where the land under it has sunk and slopes (hutGame.ts: fallen). */
  tip?: readonly number[];
  /** The sea put its fire out. */
  out?: boolean;
  size: number;
  fromSize: number;
  progress: number;
  finished: boolean;
  /** Damage, 0..4 (4: no health left); each whole step is a stage (razing.ts). */
  damage: number;
  /** Fire strength 0..1. */
  fire: number;
  /** Seconds since it was destroyed, or -1. */
  ruinS: number;
  tribe: number;
  /** How busy it is (more smoke, brighter firelight), 0..1. */
  use: number;
  /** Ground plan stretch (across, along) to fill the levelled plot exactly (hutScale). */
  scale: readonly number[];
  /** Step 9b: 0..1, someone just came out of the door (a birth): the door hanging swings. Missing = 0. */
  pulse?: number;
  /** Step 16a: a vessel that moves and turns: its frame is worked out again every sync. */
  moving?: boolean;
  /** A Storehouse's logs and market stalls, as those models' progress (woodpileProgress, marketProgress), and the kind of its Food Source (web.ts). */
  logs?: number;
  stalls?: number;
  heart?: number;
  /** The kinds of food its trade routes bring, in the order of its market's bays. */
  trades?: readonly number[];
}

interface Shown extends HutTarget {
  /** Progress shown (eases towards the target), and the size it belongs to. */
  shownP: number;
  shownSize: number;
  shownLogs?: number;
  shownStalls?: number;
  origin: THREE.Vector3;
  x: THREE.Vector3;
  up: THREE.Vector3;
  z: THREE.Vector3;
  seed: number;
  /** Step 233: how it moves under blows and comes down. */
  raze: Raze;
}

/** Parts appear over this much progress per second at most (a stage of 25 % takes about 3 s to settle in). */
const SHOW_RATE = 0.09;
/** Step 9a: a log put on the woodpile settles in over about a third of a second. */
const WOODPILE_RATE = 0.12;
/** Step 9b/10a: the render-only type of a Hut or lodge site's log heap (the rules' types 4-7 are the lodges). */
export const SITEPILE_T = 99;
/** Step 16a: render-only vessel types (the rules' Vessels draw through the kit like buildings). */
export const CANOE_T = 20;
export const BALLOON_T = 21;
const isTower = (s: { type?: number }): boolean => s.type !== undefined && isLookout(s.type);
const isLodgeT = (t: number | undefined): boolean => t !== undefined && t >= 4 && t <= 7;

const uNightDir = uniform(new THREE.Vector3(0, 1, 0));
/** Step 22: the origin of the building under the cursor (far away: none). */
const uHoverAt = uniform(new THREE.Vector3(1e6, 0, 0));
const uTimeK = seaTime;

function valueNoise3(p: N): N {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(f.mul(-2).add(3));
  const h = (o: N): N => fract(sin(dot(i.add(o), vec3(127.1, 311.7, 74.7))).mul(43758.5453));
  const x00 = mix(h(vec3(0, 0, 0)), h(vec3(1, 0, 0)), u.x);
  const x10 = mix(h(vec3(0, 1, 0)), h(vec3(1, 1, 0)), u.x);
  const x01 = mix(h(vec3(0, 0, 1)), h(vec3(1, 0, 1)), u.x);
  const x11 = mix(h(vec3(0, 1, 1)), h(vec3(1, 1, 1)), u.x);
  return mix(mix(x00, x10, u.y), mix(x01, x11, u.y), u.z);
}

const isKind = (k: N, v: number): N => step(abs(k.sub(v)), float(0.5));

/**
 * The kit material. draw: 'opaque' (solid parts, layer 0 so they are in the ambient-occlusion depth), 'cutout'
 * (thatch cards, cloth, hides; alpha-tested) or 'decal' (contact shadow and ash on the ground; blended).
 */
function kitMaterial(tex: TerrainTextures, draw: 'opaque' | 'cutout' | 'decal', art: KitArt): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0 });
  // Step 21: buildings' outlines catch a faint moonlit rim at night (not the ground decals).
  if (draw !== 'decal') mat.userData.nightRim = 0.7;
  const iO = attribute('iO', 'vec4'), iX = attribute('iX', 'vec4'), iY = attribute('iY', 'vec4');
  const iS = attribute('iS', 'vec4'), iT = attribute('iT', 'vec4'), iW = attribute('iW', 'vec4');
  const kA = attribute('kA', 'vec4'), kB = attribute('kB', 'vec4'), kC = attribute('kC', 'vec4');
  const pos = attribute('position', 'vec3'), nrm = attribute('normal', 'vec3'), tan = attribute('kTan', 'vec3');
  const X: N = iX.xyz, Y: N = iY.xyz;
  const Z: N = cross(X, Y);
  const toW = (v: N): N => X.mul(v.x).add(Y.mul(v.y)).add(Z.mul(v.z));
  // Step 233: 1000 on top of the ruin's seconds: beaten down, not burnt (it lies broken, not charred).
  const beatenV = step(500, iS.w);
  const p = iS.x, ruin = iS.w.sub(beatenV.mul(1000));
  const down = iY.w;
  const kind = kA.y;

  // Settle: each part grows from its pivot as progress passes its time (and shrinks away after tOut, or while the
  // old Hut is taken down), with a small overshoot.
  const W = 0.035;
  const isDown = step(0.5, down);
  const eIn = clamp(p.sub(kA.z).div(W), 0, 1).mul(mix(float(1), step(0, kA.z), isDown));
  const eOut = mix(clamp(kA.w.sub(p).div(W), 0, 1), float(1), isDown);
  const e = eIn.mul(eOut);
  const bk = e.sub(1);
  const ease = bk.mul(bk).mul(bk).mul(2.70158).add(bk.mul(bk).mul(1.70158)).add(1);
  const pivot: N = kB.xyz;
  const lp0: N = pivot.add(pos.sub(pivot).mul(ease));
  // Destroyed: it comes down in a heap (step 233, razing.ts), then sinks away over about a minute (not the ash).
  const ruined = step(0, ruin);
  // Damaged: the higher, the more it sags out of shape, in soft waves, so that nothing comes loose from its neighbour.
  const hurt = smoothstep(0.6, 3.4, iS.y).mul(float(1).sub(iW.z));
  const sag = valueNoise3(lp0.mul(0.55).add(dot(iO.xyz, vec3(0.37, 0.21, 0.13)))).sub(0.5);
  const up1 = clamp(lp0.y.sub(0.9), 0, 5);
  const yS = lp0.y.sub(up1.mul(hurt).mul(smoothstep(0.35, 0.75, sag.add(0.5))).mul(0.42));
  const sinkAway = smoothstep(10, 62, ruin).mul(ruined).mul(float(1).sub(isKind(kind, KIND.ash))).mul(2.6);
  // Plan stretched to the plot, and bent down with the planet's curve (the plot is level on the sphere).
  const kq = floor(iT.w.div(10));
  const sx = iT.w.sub(kq.mul(10)), sz = iO.w;
  // Step 50: a big lodge grows taller above its door (the door stays one person tall).
  const kY = kq.div(100).add(1);
  const yT = mix(yS, float(LODGE_DOOR_TOP).add(yS.sub(LODGE_DOOR_TOP).mul(kY)), step(float(LODGE_DOOR_TOP), yS));
  const crook = up1.mul(hurt).mul(sag).mul(0.42);
  const px0 = lp0.x.add(crook).mul(sx), pz0 = lp0.z.sub(crook).mul(sz);
  // Step 233: it leans and is crushed above its foot (razing.ts, bend). In the heap some parts stick up and lie askew: by
  // where each part grows from, so a part keeps together.
  const own = valueNoise3(pivot.mul(1.9).add(3.7));
  const above = max(yT.sub(FOOT_M), 0);
  const px = px0.add(iW.x.mul(above)).add(own.sub(0.5).mul(iW.z).mul(above.min(2.5)).mul(0.5)), pz = pz0.add(iW.y.mul(above)).add(own.mul(2.7).fract().sub(0.5).mul(iW.z).mul(above.min(2.5)).mul(0.5));
  const yB = yT.sub(above.mul(iW.z).mul(own.mul(0.34).add(0.73).min(1)));
  const lp: N = vec3(px, yB.sub(sinkAway).sub(px.mul(px).add(pz.mul(pz)).div(2 * R)), pz);
  // Cloth and hides move in the shared wind (more at the free bottom edge).
  // Step 108: a banner (sign) hangs like cloth.
  const cloth = max(isKind(kind, KIND.cloth), isKind(kind, KIND.sign)), hide = isKind(kind, KIND.hide);
  const windy = max(max(cloth, hide), isKind(kind, KIND.art));
  const wp = iO.xyz;
  const wdir: N = normalize(uWind.sub(Y.mul(dot(Y, uWind))));
  const seed = fract(dot(iO.xyz, vec3(0.1731, 0.3197, 0.2113)));
  const ph = seed.mul(17.3).add(dot(pos, vec3(1.3, 0.7, 2.1)));
  const gust = gustAt(wp);
  const flap = sin(uTimeK.mul(3.1).add(ph)).mul(0.5).add(sin(uTimeK.mul(5.3).add(ph.mul(1.7))).mul(0.25));
  // Step 9b: iT.x packs use (0..1) and the door pulse (0..50, steps of 2): someone pushing out through the hanging.
  const pulseK = floor(iT.x.mul(0.5));
  const useV = iT.x.sub(pulseK.mul(2));
  const doorPulse = pulseK.div(50);
  const push = doorPulse.mul(sin(uTimeK.mul(7.0)).mul(0.25).add(0.75)).mul(0.55).mul(kC.w).mul(cloth);
  const windOff: N = wdir.mul(gust.mul(0.6).add(flap.mul(0.4))).add(Z.mul(flap.mul(0.15))).mul(kC.w.mul(windy).mul(mix(float(0.12), float(0.32), cloth))).mul(e).add(Z.mul(push));
  mat.positionNode = wp.add(toW(lp)).add(windOff);
  // Step 22: the hover outline's mask: this part belongs to the building under the cursor (its origin is uHoverAt).
  if (draw !== 'decal') mat.mrtNode = outlineMask(varying(step(length(wp.sub(uHoverAt)), float(0.05)), 'vHoverB'));

  // Varyings packed into vec4s (the GPU allows 16 vertex outputs, three's lighting uses several).
  // (Patterns stay where they are on a part as it moves: the place before the bend.)
  const vL = varying(vec4(px0, yT, pz0, kB.w));
  const vU = varying(vec4(attribute('uv', 'vec2'), iX.w, seed));
  const vK = varying(vec4(kA.x, kA.y, useV, dot(Y, uNightDir)));
  const vC = varying(kC);
  const vNo = varying(vec4(normalize(toW(nrm)), iT.z));
  const vTa = varying(vec4(normalize(toW(tan)), iT.y));
  // (Step 233: what is hung on last, banners and signs, and what has no cover, stones and fires, isn't torn open.)
  const vS = varying(vec4(iS.x, iS.y.mul(step(kA.z, float(1.001))).mul(float(1).sub(iW.w)), iS.z, iS.w));
  const vLocal = vL.xyz, vB = vL.w, vUv = vU.xy, vTribe = vU.z, vSeed = vU.w;
  const vA = vK;
  const vUpDotSun = vK.w;
  const vN = vNo.xyz, vT = vTa.xyz;

  const tiles = fixedArray(tex.manifest.materials.map((m) => m.tileM), 'float');
  const dyes = fixedArray(TRIBE_DYES.map((h) => new THREE.Color(h)), 'color');

  const fragKind = vA.y;
  const fp = vS.x, fdmg = vS.y, ffire = vS.z;
  const beaten = step(500, vS.w), fruin = vS.w.sub(beaten.mul(1000));
  const fRuined = step(0, fruin), fBurnt = fRuined.mul(float(1).sub(beaten));
  // Walls: daub over wattle; patches have fallen off (more with damage) and show the wattle.
  const isWall = isKind(fragKind, KIND.wall);
  const daubOn = step(vB, fp);
  const patch = valueNoise3(vLocal.mul(vec3(1.6, 2.2, 1.6)).add(vSeed.mul(7.1)));
  // Fallen daub: some patches always (more low down, where rain splashes), more with each damage step.
  const fallLevel = fdmg.mul(0.11).add(0.17).add(smoothstep(0.7, 0.05, vLocal.y).mul(0.12)).add(fRuined.mul(0.2));
  const fallen = step(patch, fallLevel);
  const wallLayer = mix(float(KL.wattle), float(KL.daub), daubOn.mul(float(1).sub(fallen)));
  const layerF = mix(vA.x, wallLayer, isWall);
  const layer = int(layerF.add(0.5));
  const tile = tiles.element(layer);
  const uvT = vUv.div(tile);
  const base = texture(tex.colour, uvT).depth(layer);
  const surf = texture(tex.surface, uvT).depth(layer);
  const nt = texture(tex.normal, uvT).depth(layer).xy.mul(2).sub(1);
  let col: N = base.rgb.mul(vC.rgb);
  const dye: N = dyes.element(int(vTribe.add(0.5)));
  const lum = dot(base.rgb, vec3(0.2126, 0.7152, 0.0722));
  let emissive: N = vec3(0);
  let alpha: N = float(1);
  const night = smoothstep(0.08, -0.12, vUpDotSun);
  const flick = sin(uTimeK.mul(11.0).add(vSeed.mul(40))).mul(0.12).add(sin(uTimeK.mul(17.3).add(vSeed.mul(9))).mul(0.08)).add(0.9);
  const use = vK.z;

  // Wall edges of fallen patches darken (the daub's broken lip); a little more grime low down.
  col = mix(col, col.mul(0.55), isWall.mul(daubOn).mul(smoothstep(0.03, 0.0, abs(patch.sub(fallLevel)))));
  // Painted marks near the door on the daub: a zigzag band in the tribe dye and ochre dots.
  const paintW = vC.w.mul(isWall).mul(daubOn).mul(float(1).sub(fallen));
  const zz = abs(fract(vUv.x.mul(2.4)).sub(0.5)).mul(2);
  const band = smoothstep(0.045, 0.02, abs(vLocal.y.sub(0.55).sub(zz.mul(0.12))));
  const dots = smoothstep(0.05, 0.03, length(vec2(fract(vUv.x.mul(1.2)).sub(0.5).mul(0.83), vLocal.y.sub(0.32))));
  const weather = smoothstep(0.25, 0.6, valueNoise3(vLocal.mul(6.0)));
  col = mix(col, dye.mul(0.75).mul(lum.mul(1.4).add(0.3)), band.mul(paintW).mul(weather).mul(0.9));
  col = mix(col, vec3(0.42, 0.2, 0.07), dots.mul(paintW).mul(weather).mul(0.85));

  // Thatch: scorched patches with damage; char spreading with the fire (glowing at the front); all char once burnt.
  const spread = vC.w;
  const scorchN = valueNoise3(vLocal.mul(1.6).add(vSeed.mul(3.3))).mul(0.7).add(valueNoise3(vLocal.mul(5.0)).mul(0.3));
  const scorched = smoothstep(fdmg.mul(0.1).add(0.02), fdmg.mul(0.1).sub(0.02), scorchN).mul(step(0.5, fdmg)).mul(thatchyF(fragKind));
  const front = ffire.mul(1.25).sub(0.1);
  const burnt = max(smoothstep(front, front.sub(0.12), spread).mul(step(0.001, ffire)), fBurnt).mul(thatchyF(fragKind));
  col = mix(col, col.mul(0.22).add(vec3(0.02, 0.016, 0.012)), scorched);
  col = mix(col, vec3(0.025, 0.02, 0.018), burnt);
  const frontBand = smoothstep(front.sub(0.16), front, spread).mul(smoothstep(front.add(0.05), front, spread)).mul(step(0.001, ffire)).mul(thatchyF(fragKind));
  emissive = emissive.add(vec3(2.2, 0.75, 0.15).mul(frontBand).mul(flick).mul(smoothstep(0.45, 0.75, valueNoise3(vLocal.mul(3.0).add(uTimeK.mul(0.6))))));
  // Wood, rope and walls char once the Hut burns down.
  col = mix(col, col.mul(0.12), fBurnt.mul(float(1).sub(thatchyF(fragKind))).mul(smoothstep(0, 3, fruin)));

  // Thatch cards: ragged lower edge (straw tips of different lengths), holes with damage.
  const isCard = isKind(fragKind, KIND.card);
  const strawJag = valueNoise3(vec3(vUv.x.mul(42), 0.5, vSeed)).mul(0.11).add(valueNoise3(vec3(vUv.x.mul(6), 1.5, vSeed)).mul(0.07)).add(0.02);
  // Holes burnt or torn through the courses only once damaged.
  const cardA = smoothstep(strawJag.sub(0.012), strawJag.add(0.012), vB).mul(float(1).sub(step(scorchN, fdmg.mul(0.1))));
  alpha = mix(alpha, cardA, isCard);
  // Courses are darker just below the next course (its shadow), lighter at their tips.
  col = col.mul(mix(float(1), mix(float(0.8), float(1.06), smoothstep(0.55, 0.05, vB)), isCard));

  // Cloth (door hanging, banner): dyed, with painted chevrons; tears with damage; burns away.
  const chev = abs(fract(vUv.x.mul(2.2)).sub(0.5));
  const stripe = smoothstep(0.07, 0.04, abs(fract(vUv.y.mul(1.3).add(chev.mul(0.7))).sub(0.5)));
  const signK = isKind(fragKind, KIND.sign);
  // (cloth is worked out per corner; a part is one kind throughout.)
  // Step 108: sun-faded and grubby in patches, so the brighter dyes still look like worn cloth.
  const clothWear = valueNoise3(vLocal.mul(1.9).add(vSeed.mul(5))).mul(0.6).add(valueNoise3(vLocal.mul(6.7).add(vSeed)).mul(0.4));
  const clothDye = mix(dye.mul(0.62), mix(dye, vec3(dot(dye, vec3(0.2126, 0.7152, 0.0722))), 0.16).mul(1.12), smoothstep(0.25, 0.7, clothWear));
  const clothCol = clothDye.mul(lum.mul(3.1).sub(0.06).max(0.05)).mul(mix(float(1), float(0.45), stripe.mul(float(1).sub(signK))));
  col = mix(col, clothCol, cloth);
  // Step 108: a dyed cloth with the tribe's sign and a border painted in bone white (uv 0..1 over the piece; b.w = its
  // height against its width). The signs lie in the decal atlas (tribeSigns.ts).
  const sgY = vUv.y.sub(0.5).mul(vB).add(0.5);
  const sgQ = vec2(vUv.x, sgY).sub(0.5).div(0.82).add(0.5);
  const sgIn = step(abs(sgQ.x.sub(0.5)), 0.5).mul(step(abs(sgQ.y.sub(0.5)), 0.5));
  const sgC = clamp(sgQ, 0, 1);
  const sgUv = vec2(floor(vTribe.add(0.5)).mul(SIGN_ATLAS.step).add(sgC.x.mul(SIGN_ATLAS.cell)).add(SIGN_ATLAS.x).div(2048), float(1).sub(float(SIGN_ATLAS.y).add(float(1).sub(sgC.y).mul(SIGN_ATLAS.cell)).div(art.height)));
  const tear = step(valueNoise3(vLocal.mul(4.0).add(vSeed)), fdmg.mul(0.13).add(0.02));
  alpha = alpha.mul(mix(float(1), float(1).sub(tear), windy)).mul(mix(float(1), float(1).sub(max(fRuined, step(0.5, ffire))), windy));
  // Step 16a: T8 art pieces (canoe paint, the balloon's sun sign, pennants, the heron prow, charms) from the decal
  // atlas; their red paint takes the tribe dye.
  const artK = isKind(fragKind, KIND.art);
  const aRect = art.rects.element(int(vA.x.add(0.5)));
  const aUv = vec2(aRect.x.add(clamp(vUv.x, 0.002, 0.998).mul(aRect.z)), float(1).sub(aRect.y).sub(float(1).sub(clamp(vUv.y, 0.002, 0.998)).mul(aRect.w)));
  // (One read serves both: a part is a sign or an art piece.)
  const aTex = texture(art.map, mix(aUv, sgUv, signK));
  const aOver = aTex.r.sub(max(aTex.g, aTex.b)), aRedKit = smoothstep(0.16, 0.36, aOver).mul(max(step(vA.x, 2.5), step(4.5, vA.x)));
  // (The tribes' own cloths, id 5 on: by how pure the red is, so its dark threads take the dye and tawny fur does not.)
  const aRed = TRIBE_LOOKS ? mix(aRedKit, smoothstep(0.68, 0.8, aOver.div(aTex.r.add(0.004))), step(4.5, vA.x)) : aRedKit;
  const aLum = dot(aTex.rgb, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, mix(aTex.rgb, dye.mul(aLum.mul(2.6).add(0.08)), aRed), artK);
  alpha = mix(alpha, aTex.a, artK);
  const sgEdge = max(abs(vUv.x.sub(0.5)).sub(0.5).negate(), float(0)).min(max(float(0.5).sub(abs(vUv.y.sub(0.5))).mul(vB), float(0)));
  const sgBorder = smoothstep(0.035, 0.05, sgEdge).mul(smoothstep(0.095, 0.08, sgEdge));
  const sgWorn = smoothstep(0.12, 0.4, valueNoise3(vLocal.mul(5.0).add(vSeed))).mul(0.25).add(0.75);
  // Bone white; on the Owl's bright yellow, soot black.
  col = mix(col, mix(vec3(0.74, 0.66, 0.51), vec3(0.05, 0.036, 0.024), step(2.5, vTribe)).mul(lum.mul(0.8).add(0.65)), max(smoothstep(0.35, 0.65, aTex.a).mul(sgIn), sgBorder).mul(sgWorn).mul(signK));
  // Step 10a: painted hides (the Truthsinger's drum-house and drum): spirals in a loose grid and a wave band, in the
  // tribe dye with ochre dots between; worn where the paint has rubbed off. uv is in metres on the hide.
  const paintedK = isKind(fragKind, KIND.painted);
  const spCell = floor(vUv.div(1.35));
  const spRnd = fract(sin(dot(spCell, vec2(12.9898, 78.233))).mul(43758.5453));
  const spQ = fract(vUv.div(1.35)).sub(0.5).sub(vec2(spRnd, fract(spRnd.mul(7.3))).sub(0.5).mul(0.18));
  const spR = length(spQ);
  const spA = atan(spQ.y, spQ.x).div(6.2832);
  const spLine = smoothstep(0.2, 0.07, abs(fract(spR.mul(7.5).sub(spA)).sub(0.5))).mul(smoothstep(0.42, 0.36, spR)).mul(step(0.3, spRnd));
  const wave = smoothstep(0.05, 0.02, abs(fract(vUv.y.div(2.6)).sub(0.12).sub(sin(vUv.x.mul(4.2)).mul(0.025))));
  const pDots = smoothstep(0.06, 0.035, length(fract(vUv.mul(vec2(2.4, 2.4))).sub(0.5))).mul(step(spR, 0.1).oneMinus().mul(step(0.3, spRnd).oneMinus()));
  const worn = smoothstep(0.2, 0.55, valueNoise3(vLocal.mul(3.1).add(vSeed.mul(2.0))));
  col = mix(col, dye.mul(lum.mul(1.6).add(0.18)), max(spLine, wave).mul(worn).mul(paintedK).mul(0.92));
  col = mix(col, vec3(0.45, 0.24, 0.08).mul(lum.add(0.5)), pDots.mul(worn).mul(paintedK).mul(0.8));
  // Carved posts: dye in the recesses.
  col = mix(col, mix(col, dye.mul(0.7), smoothstep(0.5, 0.32, surf.y).mul(0.85)), isKind(fragKind, KIND.carved));
  // Dark inside; firelight through the door and the smoke hole at night (and while it burns); embers.
  col = col.mul(mix(float(1), float(0.1), isKind(fragKind, KIND.dark)));
  const glowK = isKind(fragKind, KIND.glow);
  // Step 8: use 0 = nobody home (the fire inside is out); the light comes and goes over a moment.
  const glowI = night.mul(0.9).add(0.04).mul(use.mul(0.6).add(0.4)).mul(smoothstep(0.0, 0.1, use)).mul(flick).mul(float(1).sub(fRuined)).add(ffire.mul(1.5));
  emissive = emissive.add(vec3(1.0, 0.42, 0.12).mul(glowI).mul(glowK).mul(2.2));
  col = mix(col, vec3(0.02), glowK);
  const emb = isKind(fragKind, KIND.ember);
  emissive = emissive.add(vec3(1.0, 0.3, 0.05).mul(emb).mul(smoothstep(0.0, 0.1, use)).mul(flick).mul(night.mul(1.6).add(0.25)).mul(smoothstep(0.35, 0.7, valueNoise3(vLocal.mul(14).add(uTimeK.mul(0.4))))));
  col = mix(col, vec3(0.03, 0.025, 0.02), emb);
  // Step 8: spirit grooves (the Spirit Circle's carvings): turquoise, pulsing slowly; faint at dusk, clear at night.
  const spiritK = isKind(fragKind, KIND.spirit);
  const pulse = sin(uTimeK.mul(0.85).add(vSeed.mul(5.0))).mul(0.22).add(sin(uTimeK.mul(0.31).add(1.3)).mul(0.13)).add(0.8);
  const spiritI = night.mul(0.9).add(0.1).mul(pulse).mul(vB);
  emissive = emissive.add(vec3(0.12, 0.95, 0.82).mul(spiritI).mul(spiritK).mul(1.5));
  col = mix(col, col.mul(vec3(0.35, 0.55, 0.55)), spiritK);
  // Ground contact: everything darkens towards the ground (with the post AO and the decal band).
  const solidish = float(1).sub(max(max(glowK, emb), spiritK));
  col = col.mul(mix(float(1), mix(float(0.55), float(1), smoothstep(0.0, 0.55, vLocal.y)), solidish));

  // Decals: contact shadow (fades as the ruin sinks) and ash (only after destruction, thinning out over a minute).
  const contact = isKind(fragKind, KIND.contact);
  const ash = isKind(fragKind, KIND.ash);
  const ashN = valueNoise3(vLocal.mul(1.7).add(vSeed));
  const ashA = vB.mul(fBurnt).mul(smoothstep(0.2, 0.45, ashN.add(0.35).sub(smoothstep(20, 62, fruin).mul(0.9))));
  // Step 8: the fire's ash bed (grey ash and charcoal, glowing specks near the middle) and trampled earth with
  // footprints (a jittered grid of small pressed ovals, each turned its own way).
  const ashBed = isKind(fragKind, KIND.ashBed);
  const trample = isKind(fragKind, KIND.trample);
  const fpCell = floor(vLocal.xz.div(0.32));
  const fpRnd = fract(sin(dot(fpCell, vec2(12.9898, 78.233))).mul(43758.5453));
  const fpRnd2 = fract(fpRnd.mul(31.7));
  const fpAng = fpRnd.mul(6.283);
  const fpQ = fract(vLocal.xz.div(0.32)).sub(0.5).sub(vec2(fpRnd2, fpRnd).sub(0.5).mul(0.4));
  const fpR = vec2(fpQ.x.mul(cos(fpAng)).add(fpQ.y.mul(sin(fpAng))), fpQ.y.mul(cos(fpAng)).sub(fpQ.x.mul(sin(fpAng))));
  const footprint = smoothstep(0.2, 0.12, length(fpR.mul(vec2(2.6, 1.15)))).mul(step(0.45, fpRnd2));
  if (draw === 'decal') {
    const earthN = valueNoise3(vLocal.mul(2.3).add(vSeed));
    alpha = vB.mul(0.62).mul(contact).mul(float(1).sub(smoothstep(8, 40, fruin).mul(fRuined))).add(ashA.mul(ash).mul(0.92))
      .add(vB.mul(0.95).mul(smoothstep(0.15, 0.4, ashN.add(vB.mul(0.5)))).mul(ashBed))
      .add(vB.mul(earthN.mul(0.35).add(0.4)).add(footprint.mul(0.25).mul(vB)).mul(trample));
    col = mix(vec3(0.035, 0.03, 0.025), vec3(0.05, 0.048, 0.045).mul(ashN.add(0.5)), ash);
    col = mix(col, mix(vec3(0.012, 0.011, 0.01), vec3(0.11, 0.105, 0.1), smoothstep(0.35, 0.75, ashN)).mul(mix(float(1), float(0.6), smoothstep(0.8, 1.0, vB))), ashBed);
    col = mix(col, vec3(0.15, 0.115, 0.08).mul(earthN.mul(0.35).add(0.8)).mul(float(1).sub(footprint.mul(0.4))), trample);
    emissive = emissive.add(vec3(1.0, 0.32, 0.06).mul(ashBed).mul(smoothstep(0.92, 1.0, vB)).mul(smoothstep(0.62, 0.85, valueNoise3(vLocal.mul(11).add(uTimeK.mul(0.25))))).mul(night.add(0.3)).mul(use));
    emissive = emissive.add(vec3(1.0, 0.3, 0.05).mul(ash).mul(fBurnt).mul(smoothstep(12, 0, fruin)).mul(smoothstep(0.72, 0.9, valueNoise3(vLocal.mul(9).add(uTimeK.mul(0.3))))));
  }

  // Level-of-detail cross-fade (screen-door dither): keep the pixel if dither < fade (or >= for the other level).
  const dith = interleavedGradientNoise(screenCoordinate.xy);
  const fade = vTa.w, other = vNo.w;
  const keep = mix(step(dith, fade), step(fade, dith), step(0.5, other));

  // Normals: tangent-space map onto the part's frame.
  const Nn: N = normalize(vN);
  const Tn: N = normalize(vT.sub(Nn.mul(dot(vT, Nn))));
  const Bn: N = cross(Nn, Tn);
  const strength = mix(mix(float(1), float(0.5), max(cloth, isKind(fragKind, KIND.dark))), float(0), artK);
  const nW: N = normalize(Tn.mul(nt.x.mul(strength)).add(Bn.mul(nt.y.mul(strength))).add(Nn));
  // Step 233: from the second stage on the cover is torn open: the thatch courses are gone there, and the shell, hides and
  // walls behind show the dark inside with the poles of the frame across it. Few and big, with a ragged, pale broken lip.
  const torn = smoothstep(0.75, 3.1, fdmg);
  const rent = valueNoise3(vLocal.mul(0.95).add(vSeed.mul(9.7))).mul(0.78).add(valueNoise3(vLocal.mul(4.2).add(vSeed)).mul(0.22));
  const covers = max(max(max(thatchyF(fragKind), paintedK), artK), isWall.mul(step(0.35, vLocal.y)));
  const gone = torn.mul(0.48).sub(rent).add(step(0.8, fdmg).mul(0.02));
  const open = step(0, gone).mul(covers);
  const poles = smoothstep(0.2, 0.1, abs(fract(atan(vLocal.z, vLocal.x).mul(3.4)).sub(0.5)));
  const inside = mix(vec3(0.012, 0.009, 0.007), vec3(0.17, 0.11, 0.065), poles);
  col = mix(col, inside, open);
  col = mix(col, vec3(0.36, 0.27, 0.15), smoothstep(-0.028, -0.004, gone).mul(float(1).sub(step(0, gone))).mul(covers).mul(torn).mul(0.75));
  // Step 101: roofs and walls darken and shine in the rain.
  mat.colorNode = Fn(() => dusted(wetColour(col), dot(nW, normalize(tsl.positionWorld))))();
  mat.emissiveNode = emissive;
  mat.roughnessNode = wetRough(mix(mix(surf.x, float(0.95), max(isKind(fragKind, KIND.dark), burnt)), float(0.8), artK), 0.45);
  mat.normalNode = transformNormalToView(nW);
  mat.opacityNode = alpha;
  // (Thrown away here, not through alpha: alpha to coverage would make the kept pixels of a cut-out half clear.)
  mat.maskNode = keep.greaterThan(0.5).and(open.mul(isCard).lessThan(0.5));
  if (draw === 'decal') {
    mat.transparent = true;
    mat.depthWrite = false;
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -2;
    mat.polygonOffsetUnits = -2;
  } else {
    mat.alphaTest = 0.5;
    mat.side = THREE.DoubleSide;
    if (draw === 'cutout') mat.alphaToCoverage = true;
  }
  mat.name = `kit-${draw}`;
  return mat;
}

/** The model a tribe has for this building: its own (after the tribes' Huts), else the plain one. */
function tribeModel(m: number, tribe: number): number {
  const k = DRESSED_MODELS.indexOf(m as (typeof DRESSED_MODELS)[number]);
  if (k < 0) return m;
  return TRIBE_LOOKS && tribe < DRESSED_TRIBES ? TRIBE_BUILDINGS + DRESSED_MODELS.length * tribe + k : m;
}

/** Step 8: the models a building draws: a Hut by its size and progress, the Campfire and Spirit Circle whole. */
function buildingDraws(s: { type?: number; shownSize: number; fromSize: number; shownP: number; tribe: number; ruinS?: number; shownLogs?: number; shownStalls?: number; heart?: number; trades?: readonly number[] }): { model: number; p: number; down: boolean }[] {
  // Step 57: one the Kin are still building shows its plot's marking stakes and cord (a Hut's, or a 3 x 3 building's)
  // until it is finished.
  if ((s.type === 1 || s.type === 2) && s.shownP < FINISHED_P - 1e-3) return [{ model: s.type === 1 ? MODEL.small : MODEL.balloonHut, p: Math.min(s.shownP, 0.2), down: false }];
  if (s.type === 1) return [{ model: tribeModel(MODEL.campfire, s.tribe), p: FINISHED_P, down: false }];
  if (s.type === 2) return [{ model: tribeModel(MODEL.circle, s.tribe), p: FINISHED_P, down: false }];
  // Step 9a: the woodpile shows as many logs as its progress says (the rules' count).
  if (s.type === 3) return [{ model: MODEL.woodpile, p: s.shownP, down: false }];
  // Step 9b: a Hut site's log heap (render-only type 9).
  if (s.type === SITEPILE_T) return [{ model: MODEL.sitepile, p: s.shownP, down: false }];
  // Step 10a: the four lodges (rules types 4-7) in one size, built by stages like a Hut.
  if (isLodgeT(s.type)) return [{ model: tribeModel(MODEL.shield + (s.type! - 4), s.tribe), p: s.shownP, down: false }];
  // Step 14d: the Watch Tower (rules type 8), one size.
  if (s.type === 8) return [{ model: tribeModel(MODEL.tower, s.tribe), p: s.shownP, down: false }];
  // Step 16a: the Dock and Balloon Hut (rules types 9, 10) and the vessels (render-only types).
  if (s.type === 9) return [{ model: tribeModel(MODEL.dock, s.tribe), p: s.shownP, down: false }];
  if (s.type === 10) return [{ model: tribeModel(MODEL.balloonHut, s.tribe), p: s.shownP, down: false }];
  // The Storehouse (rules type 11): one for a fishing place, or one with its court; its logs, and a bay of its market for each trade route, its own food and the other's in it.
  if (s.type === STOREHOUSE) {
    const fish = s.heart === 2, out = [{ model: tribeModel(fish ? MODEL.fishhouse : MODEL.storehouse, s.tribe), p: s.shownP, down: false }];
    if (!fish) out.push({ model: s.heart === 1 ? MODEL.huntyard : MODEL.berryyard, p: s.shownP, down: false });
    if (s.shownP >= 1 && (s.ruinS ?? -1) < 0) out.push({ model: MODEL.storelogs, p: s.shownLogs ?? 0, down: false }, { model: tribeModel(MODEL.market, s.tribe), p: s.shownStalls ?? 0, down: false }, { model: MODEL.ownwares + (s.heart ?? 0), p: s.shownStalls ?? 0, down: false });
    if (s.shownP >= 1 && (s.ruinS ?? -1) < 0) s.trades?.slice(0, 3).forEach((food, k) => out.push({ model: MODEL.inwares + k * 3 + food, p: s.shownStalls ?? 0, down: false }));
    return out;
  }
  if (s.type === CANOE_T) return [{ model: MODEL.canoe, p: FINISHED_P, down: false }];
  if (s.type === BALLOON_T) return [{ model: MODEL.balloon, p: FINISHED_P, down: false }];
  const draws = hutDraws(s.shownSize, s.fromSize, s.shownP);
  const own = TRIBE_LOOKS && s.tribe < DRESSED_TRIBES ? TRIBE_HUTS + 3 * s.tribe : -1;
  return own < 0 ? draws : draws.map((d) => ({ ...d, model: own + d.model }));
}

const PROOF = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('proof') : '0';
/** Every tribe wears its own clothes and builds its own buildings (steps 134, 143); ?proof=0 brings the shared ones
 *  back (to compare speed), on the dev server only: step 192 leaves their art out of the site (tools/leftOut.mjs). */
export const TRIBE_LOOKS = PROOF !== '0' || import.meta.env.PROD;

/** Step 16a: the T8 art atlas (public/textures/kit-decals.png) and each piece's rectangle (x, y, w, h in 0..1, from the top left). */
export interface KitArt {
  map: THREE.Texture;
  rects: N;
  /** Its height, px. */
  height: number;
}
/** Rectangles as written by tools/kitDecals.mjs (kit-decals.json), in DECAL order. */
const DECAL_RECTS: [number, number, number, number][] = [
  [0.112793, 0, 0.773926, 0.3125], [0, 0.321289, 0.25, 0.482422], [0.25, 0.416016, 0.25, 0.291992], [0.5, 0.356445, 0.25, 0.411133], [0.779785, 0.3125, 0.189941, 0.5],
];
function loadKitArt(): KitArt {
  const map = new KeptTextureLoader().load(`${import.meta.env.BASE_URL}textures/kit-decals${TRIBE_LOOKS ? '-tribes' : ''}.png`);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const [w, h] = TRIBE_ATLAS;
  const rects = TRIBE_LOOKS
    ? [...DECAL_RECTS.map(([x, y, rw, rh]) => [x, (y * 1024) / h, rw, (rh * 1024) / h]), ...TRIBE_ARTS.flatMap((a) => Object.values(a)).map(({ rect: r }) => [r[0] / w, r[1] / h, r[2] / w, r[3] / h])]
    : DECAL_RECTS;
  return { map, rects: fixedArray(rects.map((r) => new THREE.Vector4(...r)), 'vec4'), height: TRIBE_LOOKS ? h : 1024 };
}

/** 1 on thatch (shell or card) fragments. */
function thatchyF(k: N): N {
  return max(isKind(k, KIND.shell), isKind(k, KIND.card));
}

interface Batch {
  mesh: THREE.Mesh;
  geom: THREE.InstancedBufferGeometry;
  /** Per-instance data, 20 floats each: iO, iX, iY, iS, iT (one vertex buffer: the GPU allows only 8). */
  inst: THREE.InstancedInterleavedBuffer;
  n: number;
  triangles: number;
  /** Where its copies stand and how far they reach (m): left out of a view that none of them is in. */
  box: THREE.Box3;
  reach: number;
  partR: number;
}

const INST = ['iO', 'iX', 'iY', 'iS', 'iT', 'iW'] as const;
const INST_STRIDE = 24;
/** Per-vertex floats: position 3, normal 3, kTan 3, uv 2, kA 4, kB 4, kC 4. */
const V_STRIDE = 23;

function makeBatch(g: KitGeometry, mat: THREE.Material, name: string, layer: number, shadows: boolean): Batch {
  const geom = new THREE.InstancedBufferGeometry();
  geom.setIndex(new THREE.BufferAttribute(g.index, 1));
  const nv = g.position.length / 3;
  const data = new Float32Array(nv * V_STRIDE);
  const parts: [Float32Array, number][] = [[g.position, 3], [g.normal, 3], [g.tangent, 3], [g.uv, 2], [g.a, 4], [g.b, 4], [g.c, 4]];
  for (let v = 0; v < nv; v++) {
    let o = v * V_STRIDE;
    for (const [arr, n] of parts) for (let k = 0; k < n; k++) data[o++] = arr[v * n + k];
  }
  const ib = new THREE.InterleavedBuffer(data, V_STRIDE);
  let off = 0;
  for (const [nm, n] of [['position', 3], ['normal', 3], ['kTan', 3], ['uv', 2], ['kA', 4], ['kB', 4], ['kC', 4]] as const) {
    geom.setAttribute(nm, new THREE.InterleavedBufferAttribute(ib, n, off));
    off += n;
  }
  const inst = new THREE.InstancedInterleavedBuffer(new Float32Array(CAP * INST_STRIDE), INST_STRIDE, 1);
  // Not DynamicDrawUsage: in three r187 WebGPU that re-uploads the whole buffer on every draw of every pass (Attributes.js), ~20 MB a frame (step 7b2). needsUpdate uploads it once when it changes.
  INST.forEach((nm, k) => geom.setAttribute(nm, new THREE.InterleavedBufferAttribute(inst, 4, k * 4)));
  geom.instanceCount = 0;
  const mesh = new THREE.Mesh(geom, mat);
  geom.boundingSphere = new THREE.Sphere();
  mesh.castShadow = shadows;
  mesh.receiveShadow = true;
  mesh.layers.set(layer);
  mesh.name = name;
  mesh.visible = false;
  let far = 0;
  for (let k = 0; k < g.position.length; k += 3) far = Math.max(far, Math.hypot(g.position[k], g.position[k + 1], g.position[k + 2]));
  // (A part overshoots by a tenth as it settles in; cloth blows and a quake shakes by under a metre.)
  return { mesh, geom, inst, n: 0, triangles: g.triangles, box: new THREE.Box3(), reach: 0, partR: far * 1.25 + 2 };
}

/**
 * Draws every Hut: each model (small room, annex, longhouse) at each detail level is one instanced draw per
 * material (solid parts, cut-out cards and cloth, ground decals), whatever stage, damage or tribe each Hut is in.
 */
export class BuildingView {
  readonly group = new THREE.Group();
  readonly models: HutModel[][];
  /** [model][lod][draw 0 opaque, 1 cutout, 2 decal] */
  private readonly batches: (Batch | null)[][][] = [];
  /** [model]: shadow casters (detail level 2, every Hut whatever its distance). */
  private readonly shadowBatches: Batch[] = [];
  private mats: THREE.Material[] = [];
  private readonly shown = new Map<number, Shown>();
  readonly fx: HutFx;
  /** Stats: instances, draws and triangles drawn last frame (main view). */
  stats = { huts: 0, instances: 0, draws: 0, triangles: 0 };
  private readonly v = new THREE.Vector3();
  private readonly lodSlots: [number, number, number][] = [[0, 0, 0], [0, 0, 0]];

  constructor(tex: TerrainTextures) {
    this.group.name = 'buildings';
    this.models = (takeShape('huts') as HutModel[][] | undefined) ?? buildHutModels(); // step 107: built ahead
    if (TRIBE_LOOKS) this.models.push(...((takeShape('tribes') as HutModel[][] | undefined) ?? buildTribeModels()));
    const art = loadKitArt();
    const mats = [kitMaterial(tex, 'opaque', art), kitMaterial(tex, 'cutout', art), kitMaterial(tex, 'decal', art)];
    this.mats = mats;
    for (let m = 0; m < this.models.length; m++) {
      const row: (Batch | null)[][] = [];
      for (let l = 0; l < LODS; l++) {
        const hm = this.models[m][l];
        const gs = [hm.opaque, hm.cutout, hm.decal];
        row.push(gs.map((g, d) => {
          if (g.triangles === 0) return null;
          const b = makeBatch(g, mats[d], `hut-${m}-${l}-${d}`, d === 0 ? 0 : CUTOUT_LAYER, false);
          this.group.add(b.mesh);
          return b;
        }));
      }
      this.batches.push(row);
      // Shadows come from the solid parts of detail level 2: the thatch's core shell stands in for its cards.
      const sb = makeBatch(this.models[m][2].opaque, mats[0], `hut-shadow-${m}`, SHADOW_LAYER, true);
      sb.mesh.layers.enable(FIRE_SHADOW_LAYER); // step 8: the campfire's shadow too
      sb.mesh.receiveShadow = false;
      this.group.add(sb.mesh);
      this.shadowBatches.push(sb);
    }
    this.fx = new HutFx();
    this.group.add(this.fx.group);
  }

  /** Tools (tools/looks): another model in this one's place, to try a look in the running game. */
  swap(m: number, row: HutModel[]): void {
    for (const b of this.batches[m].flat()) if (b) { this.group.remove(b.mesh); b.geom.dispose(); }
    this.group.remove(this.shadowBatches[m].mesh);
    const mats = this.mats, old = this.shadowBatches[m].mesh;
    this.models[m] = row;
    this.batches[m] = row.map((hm, l) => [hm.opaque, hm.cutout, hm.decal].map((g, d) => {
      if (!g.triangles) return null;
      const b = makeBatch(g, mats[d], `hut-${m}-${l}-${d}`, d === 0 ? 0 : CUTOUT_LAYER, false);
      this.group.add(b.mesh);
      return b;
    }));
    const sb = this.shadowBatches[m] = makeBatch(row[2].opaque, old.material as THREE.Material, old.name, SHADOW_LAYER, true);
    sb.mesh.layers.enable(FIRE_SHADOW_LAYER);
    sb.mesh.receiveShadow = false;
    this.group.add(sb.mesh);
  }

  /** Replaces the Huts to draw (from the rules each tick, or the viewer). Keeps what each one shows. */
  sync(list: readonly HutTarget[]): void {
    const seen = new Set<number>();
    for (const t of list) {
      seen.add(t.key);
      let s = this.shown.get(t.key);
      if (!s) {
        const up = new THREE.Vector3(t.dir[0], t.dir[1], t.dir[2]).normalize();
        const fwd = new THREE.Vector3(t.fwd[0], t.fwd[1], t.fwd[2]);
        fwd.sub(up.clone().multiplyScalar(fwd.dot(up))).normalize();
        const x = new THREE.Vector3().crossVectors(up, fwd).normalize();
        s = {
          ...t, shownP: t.finished ? FINISHED_P : Math.min(t.progress, 0.0), shownSize: t.size,
          origin: up.clone().multiplyScalar(R + t.levelM), x, up, z: fwd, seed: ((t.key * 2654435761) >>> 0) / 4294967296,
          raze: newRaze(((t.key * 2654435761) >>> 0) / 4294967296, t.damage, t.ruinS),
        };
        this.shown.set(t.key, s);
      }
      else if (t.moving) {
        s.up.set(t.dir[0], t.dir[1], t.dir[2]).normalize();
        s.z.set(t.fwd[0], t.fwd[1], t.fwd[2]);
        s.z.addScaledVector(s.up, -s.z.dot(s.up)).normalize();
        s.x.crossVectors(s.up, s.z).normalize();
        s.origin.copy(s.up).multiplyScalar(R + t.levelM);
      } else if (t.levelM !== s.levelM) {
        // Step 47: its plot rode Level Ground up or down.
        s.origin.set(t.dir[0], t.dir[1], t.dir[2]).normalize().multiplyScalar(R + t.levelM);
      }
      if (!t.moving && (t.tip || s.tip)) {
        const u = t.tip ?? t.dir;
        s.up.set(u[0], u[1], u[2]).normalize();
        s.z.set(t.fwd[0], t.fwd[1], t.fwd[2]);
        s.z.addScaledVector(s.up, -s.z.dot(s.up)).normalize();
        s.x.crossVectors(s.up, s.z).normalize();
      }
      if (t.size !== s.shownSize) {
        s.shownSize = t.size;
        s.shownP = 0;
      }
      // (Step 233: burning as it comes down, it lies charred; a vessel falls apart as it always did.)
      if (t.ruinS < 0 || t.moving) s.raze.burnt = t.fire > 0.15 || !!t.moving;
      Object.assign(s, t, { tip: t.tip, origin: s.origin, x: s.x, up: s.up, z: s.z });
    }
    for (const k of [...this.shown.keys()]) if (!seen.has(k)) this.shown.delete(k);
  }

  /** Jumps every shown progress to its target (the viewer's sliders, screenshots). */
  snap(): void {
    for (const s of this.shown.values()) s.shownP = s.finished ? FINISHED_P : s.progress;
  }

  get count(): number {
    return this.shown.size;
  }

  /** Step 22: the building (key) under the cursor, outlined; -1 none. */
  hoverKey = -1;

  /** Step 32: Earthshakes under way (where, reach m, strength 0..1): buildings in them rock and jolt (drawn only). */
  quakes: { at: THREE.Vector3; r: number; k: number }[] = [];
  /**
   * Step 233: something struck a building: it jolts away from there (from: in the world; null: from nowhere). hard: the lean
   * it swings to, m per m of height. Tells where on its wall it was struck (out: world, `up` m high), or null if it isn't there.
   */
  jolt(key: number, from: THREE.Vector3 | null, hard: number, up: number, out: THREE.Vector3, sees: (x: number, y: number, z: number) => boolean = () => true): THREE.Vector3 | null {
    const s = this.shown.get(key);
    // (Out of sight it stands as it was last seen: nothing tells of the blow.)
    if (!s || s.ruinS >= 0 || !sees(s.origin.x, s.origin.y, s.origin.z)) return null;
    const d = from ? this.v.copy(from).sub(s.origin) : null, dx = d ? d.dot(s.x) : 0, dz = d ? d.dot(s.z) : 0;
    const l = Math.hypot(dx, dz) || 1, reach = this.half(s);
    // (A big building gives less than a small one.)
    strike(s.raze, -dx, -dz, (hard * 3) / Math.max(3, reach));
    const a = d ? Math.atan2(dx / l, dz / l) : Math.random() * Math.PI * 2, r = d ? Math.min(reach, Math.max(reach * 0.6, l - 0.7)) : reach;
    return out.copy(s.origin).addScaledVector(s.x, Math.sin(a) * r).addScaledVector(s.z, Math.cos(a) * r).addScaledVector(s.up, up);
  }

  /** Half its plot, about where its wall stands (m). */
  private half(s: Shown): number {
    return s.type === 8 ? 1.5 : s.type === STOREHOUSE ? 6.4 : s.type === 2 ? 3.6 : isLodgeT(s.type) ? (s.type === 7 ? 2.6 : 4.4) : s.type === 1 ? 1 : (s.type ?? 0) === 0 && s.size === 0 ? 2.4 : 3.2;
  }

  /** Step 233: what gave way since it was last asked (razeFx.ts): a stage of damage reached, a fall begun, or the crash. */
  readonly broke: { what: 'stage' | 'sway' | 'crash'; stage: number; at: THREE.Vector3; up: THREE.Vector3; x: THREE.Vector3; z: THREE.Vector3; key: number; r: number; tall: number; type: number; lean: { x: number; z: number }; burnt: boolean }[] = [];
  private tell(s: Shown, what: 'stage' | 'sway' | 'crash'): void {
    if (s.out && what !== 'stage') return; // (the water takes it: no dust)
    if (this.broke.length > 40) this.broke.shift();
    const r = this.half(s);
    this.broke.push({ what, stage: s.raze.stage, at: s.origin, up: s.up, x: s.x, z: s.z, key: s.key, r, tall: isTower(s) ? 6.5 : s.type === 2 ? 2.5 : 2.2 + r * 0.45, type: s.type ?? 0, lean: { x: s.raze.leanX, z: s.raze.leanZ }, burnt: s.raze.burnt });
  }

  private razeStep(s: Shown, dt: number): void {
    const r = s.raze;
    stepRaze(r, dt, Math.min(3.99, s.damage), s.ruinS, isTower(s) ? FALLS.tower : s.type === 2 ? FALLS.stones : FALLS.home);
    if (s.moving) return;
    if (s.ruinS < 0) {
      const now = RAZE_STAGES.filter((k) => r.damage >= k).length;
      if (now > r.stage) { r.stage = now; this.tell(s, 'stage'); } else r.stage = now;
      r.fell = 0;
    } else if (r.fell < 1) { r.fell = 1; if (s.ruinS < SWAY_S + 0.5) this.tell(s, 'sway'); }
    else if (r.fell < 2 && s.ruinS >= CRASH_S - 0.1) { r.fell = 2; if (s.ruinS < CRASH_S + 1) this.tell(s, 'crash'); }
  }

  private shakeT = 0;
  private readonly saveO = new THREE.Vector3();
  private readonly saveU = new THREE.Vector3();

  update(camera: THREE.Camera, dt: number, sunDir: THREE.Vector3): void {
    uNightDir.value.copy(sunDir);
    for (const row of this.batches) for (const lods of row) for (const b of lods) if (b) b.n = 0;
    for (const b of this.shadowBatches) b.n = 0;
    const cam = camera.position;
    let huts = 0;
    this.shakeT += dt;
    for (const s of this.shown.values()) {
      this.razeStep(s, dt);
      // Step 32: rocked by a quake: the origin jolts about and the building tilts, hardest near the middle.
      let shook = false;
      for (const q of this.quakes) {
        const dq = s.origin.distanceTo(q.at);
        if (dq >= q.r || q.k <= 0) continue;
        const w = q.k * (1 - dq / q.r);
        const t = this.shakeT * 13 + s.seed * 7.1;
        if (!shook) {
          this.saveO.copy(s.origin);
          this.saveU.copy(s.up);
          shook = true;
        }
        const jx = (Math.sin(t) + 0.6 * Math.sin(t * 2.7 + 1.3)) * 0.09 * w, jz = (Math.sin(t * 1.3 + 2.1) + 0.6 * Math.sin(t * 3.1)) * 0.09 * w;
        s.origin.addScaledVector(s.x, jx).addScaledVector(s.z, jz).addScaledVector(s.up, Math.abs(Math.sin(t * 2.2)) * 0.05 * w);
        s.up.addScaledVector(s.x, jx * 0.5).addScaledVector(s.z, jz * 0.5).normalize();
      }
      const target = s.finished ? FINISHED_P : s.progress;
      s.shownP = s.shownP < target ? Math.min(target, s.shownP + (s.type === 3 || s.type === SITEPILE_T ? WOODPILE_RATE : SHOW_RATE) * dt) : target;
      if (s.type !== undefined && isStore(s.type)) {
        const ease = (shown: number | undefined, to: number): number => (shown === undefined || shown > to ? to : Math.min(to, shown + WOODPILE_RATE * dt));
        s.shownLogs = ease(s.shownLogs, s.logs ?? 0);
        s.shownStalls = ease(s.shownStalls, s.stalls ?? 0);
      }
      const d = this.v.copy(s.origin).sub(cam).length();
      // Detail level and cross-fade (one or two levels, in reused slots).
      const lods = this.lodSlots;
      let nl = 1;
      let lod = LODS - 1;
      for (let k = 0; k < LOD_DIST.length; k++) if (d < LOD_DIST[k] * (1 + LOD_BAND)) {
        lod = k;
        break;
      }
      const edge = LOD_DIST[lod];
      if (lod < LODS - 1 && d > edge * (1 - LOD_BAND)) {
        const f = (d - edge * (1 - LOD_BAND)) / (2 * edge * LOD_BAND);
        lods[0][0] = lod; lods[0][1] = 1 - f; lods[0][2] = 0;
        lods[1][0] = lod + 1; lods[1][1] = 1 - f; lods[1][2] = 1;
        nl = 2;
      } else {
        lods[0][0] = lod; lods[0][1] = 1; lods[0][2] = 0;
      }
      huts++;
      for (const dr of buildingDraws(s)) {
        const sb = this.shadowBatches[dr.model];
        if (sb.n < CAP) this.write(sb, s, dr.p, dr.down, 1, 0);
        for (let k = 0; k < nl; k++) {
          const lv = lods[k];
          for (const b of this.batches[dr.model][lv[0]]) {
            if (!b || b.n >= CAP) continue;
            this.write(b, s, dr.p, dr.down, lv[1], lv[2]);
          }
        }
      }
      if (shook) {
        s.origin.copy(this.saveO);
        s.up.copy(this.saveU);
      }
    }
    let draws = 0, tris = 0, inst = 0;
    for (const b of this.shadowBatches) this.finish(b);
    for (const row of this.batches)
      for (const lods of row)
        for (const b of lods) {
          if (!b) continue;
          this.finish(b);
          if (b.n > 0) {
            draws++;
            tris += b.n * b.triangles;
            inst += b.n;
          }
        }
    this.stats = { huts, instances: inst, draws, triangles: tris };
    const hv = this.shown.get(this.hoverKey);
    if (hv) uHoverAt.value.copy(hv.origin);
    else uHoverAt.value.set(1e6, 0, 0);
    this.fx.update(camera, this.shown.values(), this.models, dt);
  }

  private finish(b: Batch): void {
    b.geom.instanceCount = b.n;
    b.mesh.visible = b.n > 0;
    if (b.n > 0) {
      const ball = b.box.getBoundingSphere(b.geom.boundingSphere!);
      ball.radius += b.reach;
      b.inst.clearUpdateRanges();
      b.inst.addUpdateRange(0, b.n * INST_STRIDE);
      b.inst.needsUpdate = true;
    }
  }

  private write(b: Batch, s: Shown, p: number, down: boolean, fade: number, other: number): void {
    // Written in place (no temporary array: this runs for every part of every building, every frame).
    const A = b.inst.array as Float32Array;
    const o = b.n * INST_STRIDE;
    if (b.n === 0) {
      b.box.makeEmpty();
      b.reach = 0;
    }
    b.box.expandByPoint(s.origin);
    b.reach = Math.max(b.reach, b.partR * Math.max(1, s.scale[0], s.scale[1], s.scale[2] ?? 1));
    A[o] = s.origin.x; A[o + 1] = s.origin.y; A[o + 2] = s.origin.z; A[o + 3] = s.scale[1];
    A[o + 4] = s.x.x; A[o + 5] = s.x.y; A[o + 6] = s.x.z; A[o + 7] = s.tribe;
    A[o + 8] = s.up.x; A[o + 9] = s.up.y; A[o + 10] = s.up.z; A[o + 11] = down ? 1 : 0;
    A[o + 12] = p; A[o + 13] = Math.min(3.2, s.raze.damage); A[o + 14] = s.fire; A[o + 15] = s.ruinS < 0 || s.raze.burnt ? s.ruinS : s.ruinS + 1000;
    A[o + 16] = Math.min(1, s.use) + 2 * Math.round((s.pulse ?? 0) * 50); A[o + 17] = fade; A[o + 18] = other;
    // Step 50: iT.w packs the plan stretch across (under 10) and the lodge's height stretch over its door, in hundredths
    // above 1, times 10.
    A[o + 19] = s.scale[0] + 10 * Math.round(((s.scale[2] ?? 1) - 1) * 100);
    A[o + 20] = s.raze.leanX; A[o + 21] = s.raze.leanZ; A[o + 22] = s.raze.crush; A[o + 23] = s.type === 1 || s.type === 2 ? 1 : 0;
    b.n++;
  }

  /** The top of the roof over a building's middle (never its chimney), while it stands; null if none does there. */
  roofTop(at: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 | null {
    for (const s of this.shown.values()) {
      if (s.ruinS >= 0 || s.origin.distanceTo(at) > 3) continue;
      for (const dr of buildingDraws(s)) {
        if (dr.p < 1 || dr.down) continue;
        const hm = this.models[dr.model][0];
        let p: readonly number[] | undefined;
        for (const q of [...hm.smoke, ...hm.flames.map((x) => x.p)]) if (Math.hypot(q[0], q[2]) < 1.3 && (!p || q[1] > p[1])) p = q;
        if (!p) continue;
        const px = p[0] * s.scale[0], pz = p[2] * s.scale[1];
        return out.copy(s.origin).addScaledVector(s.x, px).addScaledVector(s.up, stretchY(p[1], s.scale[2]) - (px * px + pz * pz) / (2 * R)).addScaledVector(s.z, pz);
      }
    }
    return null;
  }

  /** A home's doorway on the ground (the place of its door's light at night), `z` m out from the middle; null if it is not drawn. */
  homeDoor(at: THREE.Vector3, z: number, out = new THREE.Vector3()): THREE.Vector3 | null {
    for (const s of this.shown.values()) if (s.origin.distanceTo(at) <= 3) return out.copy(s.origin).addScaledVector(s.z, z * s.scale[1]);
    return null;
  }

  /**
   * Step 8: the buildings' lights for the shared fire light list: each Campfire (warm, ~14 m, flickering), the doors
   * of Huts with someone home (dim; only at dusk and night) and the Spirit Circle's totem (faint turquoise, pulsing).
   * fuel: each campfire's strength by key (1 = a good fire). night: 0 by day .. 1 at night.
   */
  fireSources(out: FireSource[], night: number, fuel: (key: number) => number): void {
    const at = (s: Shown, x: number, y: number, z: number): [number, number, number] => {
      const sx = x * s.scale[0], sz = z * s.scale[1], sy = stretchY(y, s.scale[2]);
      return [
        s.origin.x + s.x.x * sx + s.up.x * sy + s.z.x * sz,
        s.origin.y + s.x.y * sx + s.up.y * sy + s.z.y * sz,
        s.origin.z + s.x.z * sx + s.up.z * sy + s.z.z * sz,
      ];
    };
    for (const s of this.shown.values()) {
      if (s.out) continue;
      if (s.type === 1) {
        const f = fuel(s.key);
        if (f <= 0.01) continue;
        // Above the burning logs (their lean-to reaches ~0.75 m), so they don't shadow the whole ground.
        const [x, y, z] = at(s, 0, 1.05, 0);
        const k = 18 * f;
        out.push({ x, y, z, r: k, g: k * 0.38, b: k * 0.1, range: 10 + 4 * Math.min(1.5, f), flicker: 0.22, seed: s.key * 0.731 });
      } else if (s.type === 2) {
        if (night <= 0.01) continue;
        const [x, y, z] = at(s, 0, 2.2, -2.7);
        const k = 1.8 * (0.25 + 0.75 * night);
        out.push({ x, y, z, r: k * 0.12, g: k, b: k * 0.82, range: 6, flicker: 0.12, seed: s.key * 0.311 });
      } else if (isLodgeT(s.type)) {
        // Step 10a: a lodge's small fires (the Emberthrower's chimney mouth and fire pit) light it day and night;
        // its door glows at night.
        if (s.ruinS >= 0 || !s.finished) continue;
        const hm = this.models[tribeModel(MODEL.shield + (s.type! - 4), s.tribe)][0];
        if (hm.fires)
          for (let k = 0; k < hm.fires.length; k++) {
            const f = hm.fires[k];
            const [x, y, z] = at(s, f.p[0], f.p[1] + 0.5, f.p[2]);
            const kk = (k === 0 ? 3.5 : 6) * (0.4 + 0.6 * night);
            out.push({ x, y, z, r: kk, g: kk * 0.4, b: kk * 0.1, range: k === 0 ? 6 : 8, flicker: 0.25, seed: s.key * 0.37 + k });
          }
        if (night > 0.01) {
          const [x, y, z] = at(s, hm.hearth[0], hm.hearth[1], hm.hearth[2]);
          const k = 2.4 * night;
          out.push({ x, y, z, r: k, g: k * 0.45, b: k * 0.15, range: 6, flicker: 0.3, seed: s.key * 0.519 });
        }
      } else if (s.type === BALLOON_T) {
        // Step 16a: the balloon's fire pot lights its gondola and the underside of the envelope, day and night.
        const f = this.models[MODEL.balloon][0].fires?.[0];
        if (!f) continue;
        const [x, y, z] = at(s, f.p[0], f.p[1] + 0.4, f.p[2]);
        const kk = 4 * (0.5 + 0.5 * night);
        out.push({ x, y, z, r: kk, g: kk * 0.42, b: kk * 0.1, range: 7, flicker: 0.3, seed: s.key * 0.41 });
      } else if ((s.type ?? 0) === 0 && s.use > 0 && night > 0.01 && s.ruinS < 0 && s.finished) {
        // The firelight through the door, a step outside it (large Huts' doors are further out).
        const [x, y, z] = at(s, 0, 1.0, s.size === 2 ? 6.3 : 3.9);
        const k = 2.8 * night * Math.min(1, s.use * 2);
        out.push({ x, y, z, r: k, g: k * 0.45, b: k * 0.15, range: 6, flicker: 0.3, seed: s.key * 0.519 });
      }
    }
  }

  /** Step 8: the Campfires' bases (world, with fuel) and the Spirit Circle totems' feet, for the effects. */
  siteSpots(fuel: (key: number) => number): { fires: CampfireSpot[]; totems: { x: number; y: number; z: number; seed: number }[] } {
    const fires: CampfireSpot[] = [], totems: { x: number; y: number; z: number; seed: number }[] = [];
    for (const s of this.shown.values()) {
      if (s.out) continue;
      if (s.type === 1) {
        const p = s.origin.clone().addScaledVector(s.up, 0.05);
        fires.push({ x: p.x, y: p.y, z: p.z, fuel: fuel(s.key), seed: s.seed });
      } else if (s.type === 2) {
        const p = s.origin.clone().addScaledVector(s.up, 0.6).addScaledVector(s.z, -2.6);
        totems.push({ x: p.x, y: p.y, z: p.z, seed: s.seed });
      } else if (isLodgeT(s.type) && s.finished && s.ruinS < 0 && s.fire < 0.3) {
        // Step 10a: the lodge's small fires get the Campfire's flames and sparks (weak: embers at the chimney mouth).
        const hm = this.models[tribeModel(MODEL.shield + (s.type! - 4), s.tribe)][0];
        if (hm.fires)
          for (let k = 0; k < hm.fires.length; k++) {
            const f = hm.fires[k];
            const px = f.p[0] * s.scale[0], pz = f.p[2] * s.scale[1];
            const p = s.origin.clone().addScaledVector(s.x, px).addScaledVector(s.up, stretchY(f.p[1], s.scale[2]) - (px * px + pz * pz) / (2 * R)).addScaledVector(s.z, pz);
            fires.push({ x: p.x, y: p.y, z: p.z, fuel: f.fuel, seed: (s.seed + k * 0.37) % 1 });
          }
      }
    }
    return { fires, totems };
  }

  /** Tools: every Hut's origin (world) and local axes, for the viewer camera and tests. */
  frames(): { key: number; origin: number[]; x: number[]; up: number[]; z: number[] }[] {
    return [...this.shown.values()].map((s) => ({ key: s.key, origin: s.origin.toArray(), x: s.x.toArray(), up: s.up.toArray(), z: s.z.toArray() }));
  }
}

// ---------------------------------------------------------------- smoke and fire

const uCamRight = uniform(new THREE.Vector3(1, 0, 0));
const uCamUp = uniform(new THREE.Vector3(0, 1, 0));
const uLight = uniform(1);
/** Puffs per smoke column. */
const PUFFS = 14;
const SMOKE_CAP = 400;
const FLAME_CAP = 2400;

/** Billboard quads: corner (x, y) and puff index. */
function quads(n: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  const corner = new Float32Array(n * 4 * 3);
  const idx: number[] = [];
  for (let q = 0; q < n; q++) {
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let k = 0; k < 4; k++) {
      corner[(q * 4 + k) * 3] = c[k][0];
      corner[(q * 4 + k) * 3 + 1] = c[k][1];
      corner[(q * 4 + k) * 3 + 2] = q;
    }
    idx.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(corner, 3));
  g.setIndex(idx);
  return g;
}

/**
 * Smoke from the smoke holes (more while the Hut is in use) drifting with the shared wind, and fire: flames over
 * the burning thatch and thick dark smoke. All billboards animated in the shader; the CPU only lists sources.
 */
class HutFx {
  readonly group = new THREE.Group();
  private readonly smoke: { mesh: THREE.Mesh; geom: THREE.InstancedBufferGeometry; a: THREE.InstancedBufferAttribute; b: THREE.InstancedBufferAttribute };
  private readonly flames: { mesh: THREE.Mesh; geom: THREE.InstancedBufferGeometry; a: THREE.InstancedBufferAttribute; b: THREE.InstancedBufferAttribute };
  counts = { smoke: 0, flames: 0 };
  private readonly q = { x: 0, y: 0, z: 0 };
  private readonly v = new THREE.Vector3();

  constructor() {
    this.smoke = this.make(PUFFS, SMOKE_CAP, 'smoke');
    this.flames = this.make(1, FLAME_CAP, 'flames');
  }

  private make(puffs: number, cap: number, kind: 'smoke' | 'flames'): HutFx['smoke'] {
    const geom = quads(puffs);
    const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    const b = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    // Not DynamicDrawUsage: in three r187 WebGPU that re-uploads the whole buffer on every draw of every pass (Attributes.js), ~20 MB a frame (step 7b2). needsUpdate uploads it once when it changes.
    geom.setAttribute('fA', a);
    geom.setAttribute('fB', b);
    geom.instanceCount = 0;
    const mat = new THREE.MeshBasicNodeMaterial();
    const fA = attribute('fA', 'vec4'), fB = attribute('fB', 'vec4');
    const corner = attribute('position', 'vec3');
    const base: N = fA.xyz;
    const up: N = normalize(base);
    const strength = fA.w, seed = fB.x, dark = fB.y, scale = fB.z;
    const wdir: N = normalize(uWind.sub(up.mul(dot(up, uWind))));
    if (kind === 'smoke') {
      // Each puff rises, drifts downwind, grows and fades; dark fire smoke rises higher and thicker.
      const rate = mix(float(0.09), float(0.16), dark);
      const age = fract(uTimeK.mul(rate).add(corner.z.div(PUFFS)).add(seed));
      const rise = age.mul(mix(float(7), float(16), dark)).mul(scale);
      const drift = age.mul(age).mul(mix(float(5), float(8), dark)).mul(gustAt(base).add(0.3));
      const wob = vec3(sin(age.mul(9).add(seed.mul(30))), 0, sin(age.mul(7).add(seed.mul(17)))).mul(0.25);
      const centre: N = base.add(up.mul(rise)).add(wdir.mul(drift)).add(wob);
      // Step 17e: bigger far away (farFx.ts), so a burning village's smoke reads from the planet view.
      const size = mix(float(0.35), float(2.4), age).mul(scale).mul(mix(float(1), float(1.8), dark)).mul(length(base.sub(cameraPosition)).div(FAR_FX.near).clamp(1, 5));
      mat.positionNode = centre.add(uCamRight.mul(corner.x.mul(size))).add(uCamUp.mul(corner.y.mul(size)));
      const vAge = varying(age), vC = varying(corner.xy), vS = varying(strength), vD = varying(dark), vSeed = varying(seed.add(corner.z.mul(0.37)));
      const r = length(vC);
      const n = valueNoise3(vec3(vC.mul(2.2), vSeed.mul(10).add(vAge.mul(2))));
      const a = smoothstep(1, 0.25, r.add(n.mul(0.35))).mul(smoothstep(0, 0.12, vAge)).mul(smoothstep(1, 0.55, vAge)).mul(vS).mul(mix(float(0.32), float(0.6), vD));
      // Step 8: at night as dark as the moonlit land, warmed from below by the hearth fire through the smoke hole.
      const warmBase = smoothstep(0.3, 0.0, vAge).mul(float(1).sub(uLight)).mul(float(1).sub(vD)).mul(vS);
      mat.colorNode = mix(vec3(0.62, 0.6, 0.58), vec3(0.06, 0.055, 0.05), vD).mul(uLight.mul(0.985).add(0.015)).add(vec3(0.3, 0.12, 0.035).mul(warmBase));
      mat.opacityNode = a;
      mat.blending = THREE.NormalBlending;
    } else {
      // A flame: a flickering teardrop of fire, additive.
      const t = uTimeK.mul(2.3).add(seed.mul(20));
      const size = scale.mul(mix(float(0.8), float(1.25), fract(sin(t.mul(1.7)).mul(43.1)).mul(0.3).add(sin(t).mul(0.35).add(0.65)))).mul(length(base.sub(cameraPosition)).div(FAR_FX.near).clamp(1, 5));
      const lean = wdir.mul(corner.y.add(1).mul(0.35).mul(size));
      const centre: N = base.add(up.mul(size.mul(0.9)));
      mat.positionNode = centre.add(uCamRight.mul(corner.x.mul(size.mul(0.55)))).add(up.mul(corner.y.mul(size))).add(lean);
      const vC = varying(corner.xy), vS = varying(strength), vSeed = varying(seed);
      const yy = vC.y.mul(0.5).add(0.5);
      const width = float(1).sub(yy).mul(0.9).add(0.1).mul(smoothstep(0, 0.25, yy).mul(0.4).add(0.6));
      const n = valueNoise3(vec3(vC.x.mul(3), vC.y.mul(2).sub(uTimeK.mul(3.5)), vSeed.mul(7)));
      const n2 = valueNoise3(vec3(vC.x.mul(7), vC.y.mul(5).sub(uTimeK.mul(6.0)), vSeed.mul(3)));
      const a = smoothstep(width, width.mul(0.2), abs(vC.x).add(n.mul(0.45)).add(n2.mul(0.2))).mul(smoothstep(0.95, 0.4, yy.add(n.mul(0.35)))).mul(vS).mul(0.8);
      mat.colorNode = mix(vec3(2.4, 1.1, 0.25), vec3(1.4, 0.3, 0.04), yy).mul(a).mul(1.1);
      mat.opacityNode = a;
      mat.blending = THREE.AdditiveBlending;
    }
    mat.transparent = true;
    mat.depthWrite = false;
    mat.fog = true;
    const mesh = new THREE.Mesh(geom, mat);
    mesh.frustumCulled = false;
    mesh.layers.set(CUTOUT_LAYER);
    mesh.renderOrder = 5;
    mesh.name = `hut-${kind}`;
    this.group.add(mesh);
    return { mesh, geom, a, b };
  }

  update(camera: THREE.Camera, huts: Iterable<Shown>, models: HutModel[][], dt: number): void {
    void dt;
    const m = camera.matrixWorld.elements;
    uCamRight.value.set(m[0], m[1], m[2]).normalize();
    uCamUp.value.set(m[4], m[5], m[6]).normalize();
    const cam = camera.position;
    let ns = 0, nf = 0;
    const SA = this.smoke.a.array as Float32Array, SB = this.smoke.b.array as Float32Array;
    const FA = this.flames.a.array as Float32Array, FB = this.flames.b.array as Float32Array;
    const local = new THREE.Vector3();
    const toWorld = (s: Shown, p: readonly number[], out: THREE.Vector3): THREE.Vector3 => {
      // (Step 233: they go with the building as it leans and falls.)
      const q = this.q;
      q.x = p[0] * s.scale[0]; q.y = stretchY(p[1], s.scale[2]); q.z = p[2] * s.scale[1];
      bend(q, s.raze);
      return out.copy(s.origin).addScaledVector(s.x, q.x).addScaledVector(s.up, q.y - (q.x * q.x + q.z * q.z) / (2 * R)).addScaledVector(s.z, q.z);
    };
    for (const s of huts) {
      const far = this.v.copy(s.origin).sub(cam).length() > 900;
      if (far) continue;
      const burning = s.fire > 0 && (s.ruinS < 0 || s.ruinS < 25);
      const draws = buildingDraws(s);
      for (const dr of draws) {
        const hm = models[dr.model][0];
        const finishedRoom = dr.p >= 1.0 && !dr.down && s.ruinS < 0;
        if (finishedRoom && s.fire < 0.3) {
          for (let k = 0; k < hm.smoke.length; k++) {
            if (ns >= SMOKE_CAP) break;
            const p = hm.smoke[k];
            toWorld(s, p, local);
            SA.set([local.x, local.y, local.z, 0.35 + 0.65 * s.use], ns * 4);
            SB.set([(s.seed * 7.3 + p[2] * 0.13) % 1, 0, hm.smokeK?.[k] ?? (dr.model === MODEL.large ? 1.1 : 0.9), 0], ns * 4);
            ns++;
          }
        }
        if (burning && !dr.down) {
          const front = s.fire * 1.25 - 0.1;
          const fadeOut = s.ruinS < 0 ? 1 : Math.max(0, 1 - s.ruinS / 25);
          for (const [k, f] of hm.flames.entries()) {
            if (f.spread > front || nf >= FLAME_CAP) continue;
            toWorld(s, f.p, local);
            // Freshly caught thatch burns hardest; burnt-out parts keep low flames.
            const fresh = Math.max(0.35, 1 - (front - f.spread) * 1.5);
            FA.set([local.x, local.y, local.z, fresh * fadeOut], nf * 4);
            FB.set([((k * 0.618 + s.seed) % 1), 0, (0.3 + 0.45 * fresh) * (dr.model === MODEL.large ? 1.25 : 1), 0], nf * 4);
            nf++;
          }
          for (const [k, p] of hm.smoke.concat(hm.flames.filter((f) => f.spread < front).slice(0, 2).map((f) => f.p)).entries()) {
            if (ns >= SMOKE_CAP) break;
            toWorld(s, p, local);
            SA.set([local.x, local.y, local.z, Math.min(1, s.fire * 1.5) * fadeOut], ns * 4);
            SB.set([((s.seed + k * 0.37) % 1), 1, 1.1, 0], ns * 4);
            ns++;
          }
        }
      }
    }
    for (const [o, n] of [[this.smoke, ns], [this.flames, nf]] as const) {
      o.geom.instanceCount = n;
      o.mesh.visible = n > 0;
      if (n > 0) {
        for (const a of [o.a, o.b]) {
          a.clearUpdateRanges();
          a.addUpdateRange(0, n * 4);
          a.needsUpdate = true;
        }
      }
    }
    this.counts = { smoke: ns, flames: nf };
  }

  /** Smoke brightness follows the daylight (0 night .. 1 day). */
  setLight(l: number): void {
    uLight.value = l;
  }
}

/** Unused helper kept out of the shader: clamp a number. */
export const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
