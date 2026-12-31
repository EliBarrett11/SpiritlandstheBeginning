import { oxGeometry } from './ox';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { sdfGeometry, toModel, type Prim } from './sdfModel';
import { takeShape } from './shapesAhead';
import { wolfGeometry } from './wolfShape';
import { guardianGeometry } from './wardShape';
import { R, dirToFace, type FaceST } from './terrainMath';
import { villageCount, villageDir } from './villages';
import { cubePos, spherifyInt } from '../sim/cube';
import { GRID_N } from '../sim/planetConstants';
import type { Terrain, TreeList } from '../sim';
import { SALTSHORE } from '../sim/planetSettings';
import { FLEE, FLY, GRAZE, LAND, ALERT, PASS, HIDE, LEAP_M, WILDLIFE_RULES, WildlifeBrain, isBird, isDeerLike, isSoarer, type Animal, type WildEnv } from './wildlifeBrain';

/**
 * Terrain types update, step P2 (game step 78): the wildlife, drawn. Look only (see wildlifeBrain.ts for what they do).
 *
 * Every animal is built in code. Deer are one smooth skin each (sdfModel.ts) on 11 bones, so they bend at the neck,
 * knees and hocks; rabbits, crows and butterflies are a few rigid parts (bodies also smooth skins), each part one
 * instanced mesh shared by every animal of its kind, posed on the CPU each frame. Colours are painted into the vertices
 * to the style bible's grounded, natural look: Greenwood's red deer (hinds and antlered stags, red-brown coat, paler
 * belly and buff rump), grey-brown rabbits with white scuts, black crows, and butterflies with painted wings (orange,
 * pale yellow, blue, red). Only the deer cast shadows.
 */

const S = GRID_N + 1;
/** Villages are kept clear (their centre out to this many metres; villages are about 90 m across). */
const VILLAGE_CLEAR_M = 58;

type Pose = (a: Animal, frame: THREE.Matrix4, out: THREE.Matrix4[], time: number) => void;
/** The skinned looks on the deer's bones (step 81 adds the antelope). */
type Skinned = 'hind' | 'stag' | 'antelope' | 'zebra' | 'caribou' | 'goat';
interface SkinnedBody {
  mesh: THREE.SkinnedMesh;
  bones: THREE.Bone[];
  look: Skinned;
}
/** Animals that walk on the ground (they pitch with the slope). */
const WALKERS = new Set(['deer', 'rabbit', 'antelope', 'hare', 'lizard', 'monkey', 'frog', 'zebra', 'ostrich', 'caribou', 'snowhare', 'marshfrog', 'blacklizard', 'squirrel', 'goat', 'marmot', 'crab', 'turtle']);

interface Part {
  readonly mesh: THREE.InstancedMesh;
  n: number;
}

// ---------------------------------------------------------------------------------------------- geometry helpers

const lin = (hex: number): THREE.Color => new THREE.Color().setHex(hex, THREE.SRGBColorSpace);

/** Paints every vertex of g by a function of its position. */
function paint(g: THREE.BufferGeometry, fn: (x: number, y: number, z: number) => THREE.Color): THREE.BufferGeometry {
  const p = g.attributes.position;
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const col = fn(p.getX(i), p.getY(i), p.getZ(i));
    c[i * 3] = col.r;
    c[i * 3 + 1] = col.g;
    c[i * 3 + 2] = col.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

/** An ellipsoid (radii rx, ry, rz) at c, shaped further by a vertex function. */
function blob(rx: number, ry: number, rz: number, c: readonly number[], seg = 14, shape?: (v: THREE.Vector3) => void): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, seg, Math.max(6, (seg * 2) / 3 | 0));
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i) * rx, p.getY(i) * ry, p.getZ(i) * rz);
    shape?.(v);
    p.setXYZ(i, v.x + c[0], v.y + c[1], v.z + c[2]);
  }
  g.computeVertexNormals();
  return g;
}

/** A tapered limb from a to b (radius ra at a, rb at b). */
function limb(a: readonly number[], b: readonly number[], ra: number, rb: number, seg = 7): THREE.BufferGeometry {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const len = A.distanceTo(B);
  const g = new THREE.CylinderGeometry(rb, ra, len, seg, 1, false);
  g.translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  g.applyQuaternion(q);
  g.translate(A.x, A.y, A.z);
  return g;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // (Only position, normal and colour are used: drop the uvs so every part has the same attributes.)
  const g = mergeGeometries(
    parts.map((p) => {
      const q = p.index ? p.toNonIndexed() : p;
      q.deleteAttribute('uv');
      return q;
    }),
  );
  for (const p of parts) p.dispose();
  return g;
}

/** A flat wing outline in the x-z plane (x out from the body, z forward), as a fan of triangles from its root. */
function wingShape(outline: readonly (readonly [number, number])[], side: 1 | -1, colour: (x: number, z: number) => THREE.Color): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [];
  const root = [0, 0];
  for (let i = 0; i + 1 < outline.length; i++) {
    // (Step 94: the left wing is mirrored, so its corners go round the other way: both wings face up, lit alike.)
    for (const q of side > 0 ? [root, outline[i], outline[i + 1]] : [root, outline[i + 1], outline[i]]) {
      pos.push(q[0] * side, 0, q[1]);
      const c = colour(q[0], q[1]);
      col.push(c.r, c.g, c.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return g;
}

// ---------------------------------------------------------------------------------------------- the animals

/** Red deer, metres, facing +z, feet at y = 0 (shoulder about 1.05 m). Bones: rest transforms in the parent's frame. */
const DEER_BONES: readonly { parent: number; pos: readonly number[]; rx: number }[] = [
  { parent: -1, pos: [0, 1.1, 0], rx: 0 }, // 0 body
  { parent: 0, pos: [0, 0.0, 0.5], rx: 0.6 }, // 1 neck (along its +y)
  { parent: 1, pos: [0, 0.52, 0], rx: -0.3 }, // 2 head (forward +z)
  { parent: 0, pos: [0.11, -0.18, 0.36], rx: 0 }, // 3 front upper L
  { parent: 3, pos: [0, -0.44, 0], rx: 0 }, // 4 front lower L
  { parent: 0, pos: [-0.11, -0.18, 0.36], rx: 0 }, // 5 front upper R
  { parent: 5, pos: [0, -0.44, 0], rx: 0 }, // 6 front lower R
  { parent: 0, pos: [0.1, -0.15, -0.48], rx: 0.27 }, // 7 hind upper L
  { parent: 7, pos: [0, -0.52, 0], rx: -0.32 }, // 8 hind lower L
  { parent: 0, pos: [-0.1, -0.15, -0.48], rx: 0.27 }, // 9 hind upper R
  { parent: 9, pos: [0, -0.52, 0], rx: -0.32 }, // 10 hind lower R
];
const DEER_REST = DEER_BONES.map((b) => b.rx);

export function deerBones(): THREE.Bone[] {
  const bones = DEER_BONES.map((d) => {
    const b = new THREE.Bone();
    b.position.set(d.pos[0], d.pos[1], d.pos[2]);
    b.rotation.x = d.rx;
    return b;
  });
  DEER_BONES.forEach((d, i) => {
    if (d.parent >= 0) bones[d.parent].add(bones[i]);
  });
  return bones;
}

/** The deer's soft shapes, each in its bone's own frame. */
function deerPrims(): Prim[] {
  const P: Prim[] = [
    // Body: deep chest, barrel, round haunches, withers, short tail.
    { kind: 'ell', bone: 0, c: [0, 0.0, 0.3], r: [0.18, 0.26, 0.3] },
    { kind: 'ell', bone: 0, c: [0, -0.02, -0.05], r: [0.195, 0.22, 0.36] },
    { kind: 'ell', bone: 0, c: [0, 0.03, -0.42], r: [0.18, 0.23, 0.25] },
    { kind: 'ell', bone: 0, c: [0, 0.16, 0.26], r: [0.09, 0.1, 0.22] },
    { kind: 'ell', bone: 0, c: [0, -0.16, 0.38], r: [0.1, 0.12, 0.12] },
    { kind: 'cone', bone: 0, a: [0, 0.16, -0.62], b: [0, 0.03, -0.7], ra: 0.05, rb: 0.028, k: 0.04 },
    // Neck: thick at the chest, slim at the head.
    { kind: 'cone', bone: 1, a: [0, -0.1, 0], b: [0, 0.52, 0], ra: 0.15, rb: 0.085 },
    { kind: 'ell', bone: 1, c: [0, 0.14, 0.05], r: [0.085, 0.18, 0.09] },
    // Head: skull, long tapering muzzle, big ears.
    { kind: 'ell', bone: 2, c: [0, 0.035, 0.06], r: [0.088, 0.1, 0.135], k: 0.06 },
    { kind: 'cone', bone: 2, a: [0, 0.015, 0.1], b: [0, -0.045, 0.34], ra: 0.074, rb: 0.04, k: 0.06 },
    { kind: 'ell', bone: 2, c: [0.105, 0.135, -0.035], r: [0.042, 0.105, 0.018], rot: [0, 0, -0.85], k: 0.02 },
    { kind: 'ell', bone: 2, c: [-0.105, 0.135, -0.035], r: [0.042, 0.105, 0.018], rot: [0, 0, 0.85], k: 0.02 },
  ];
  for (const s of [1, -1]) {
    const fu = s > 0 ? 3 : 5, fl = fu + 1, hu = s > 0 ? 7 : 9, hl = hu + 1;
    P.push(
      // Shoulder blade and forearm, slim cannon, hoof.
      { kind: 'ell', bone: fu, c: [0, 0.1, 0.02], r: [0.07, 0.18, 0.11] },
      { kind: 'cone', bone: fu, a: [0, 0.04, 0], b: [0, -0.44, 0], ra: 0.07, rb: 0.038, k: 0.05 },
      { kind: 'cone', bone: fl, a: [0, 0, 0], b: [0, -0.41, 0.01], ra: 0.033, rb: 0.021, k: 0.03 },
      { kind: 'cone', bone: fl, a: [0, -0.41, 0.01], b: [0, -0.465, 0.05], ra: 0.024, rb: 0.019, k: 0.015 },
      // Thigh, gaskin down to the hock, cannon, hoof.
      { kind: 'ell', bone: hu, c: [0, 0.02, 0.04], r: [0.085, 0.2, 0.13] },
      { kind: 'cone', bone: hu, a: [0, -0.1, 0.02], b: [0, -0.52, 0], ra: 0.075, rb: 0.034, k: 0.05 },
      { kind: 'cone', bone: hl, a: [0, 0.02, -0.025], b: [0, -0.385, 0], ra: 0.034, rb: 0.021, k: 0.03 },
      { kind: 'cone', bone: hl, a: [0, -0.385, 0], b: [0, -0.44, 0.04], ra: 0.024, rb: 0.019, k: 0.015 },
    );
  }
  return P;
}

/** A little soft variation in a coat (patchy fur, not plastic). */
function fur(x: number, y: number, z: number, c: THREE.Color): THREE.Color {
  const n = Math.sin(x * 31 + z * 7) * Math.sin(y * 43 + x * 5) * Math.sin(z * 37 + y * 11) * 0.5 + Math.sin(x * 97 + y * 89 + z * 83) * 0.25;
  return c.clone().multiplyScalar(1 + 0.09 * n);
}

/** Finer, greyer speckle for small animals' fur. */
function furR(x: number, y: number, z: number, c: THREE.Color): THREE.Color {
  const n = Math.sin(x * 120 + z * 40) * Math.sin(y * 150 + x * 30) * 0.6 + Math.sin(z * 170 + y * 90) * 0.4;
  return c.clone().multiplyScalar(1 + 0.06 * n);
}

/** The deer's two looks: a hind, and a stag with antlers. */
export function deerGeometry(): { hind: THREE.BufferGeometry; stag: THREE.BufferGeometry } {
  const root = new THREE.Object3D();
  const bones = deerBones();
  root.add(bones[0]);
  root.updateMatrixWorld(true);
  const rest = bones.map((b) => b.matrixWorld.clone());
  const inv = rest.map((m) => m.clone().invert());
  const prims = deerPrims().map((p) => toModel(p, rest[p.bone]));
  const coat = lin(0x74472b), back = lin(0x54331f), belly = lin(0xa98c6c), rump = lin(0xcdb994), leg = lin(0x5c3d28), hoof = lin(0x1b1511);
  const nose = lin(0x241a14), face = lin(0x6e4630), muzzle = lin(0xb9a389), inner = lin(0x9a7a62), neckDark = lin(0x5a3522);
  const v = new THREE.Vector3();
  const mixC = (a: THREE.Color, b: THREE.Color, t: number): THREE.Color => a.clone().lerp(b, Math.max(0, Math.min(1, t)));
  const hind = sdfGeometry(prims, {
    cell: 0.019,
    k: 0.09,
    bones: DEER_BONES.length,
    blend: 0.028,
    paint: (x, y, z, bone) => fur(x, y, z, deerPaint(x, y, z, bone)),
  });
  function deerPaint(x: number, y: number, z: number, bone: number): THREE.Color {
      v.set(x, y, z).applyMatrix4(inv[bone]);
      if (bone === 2) {
        if (v.z > 0.32) return nose;
        if (Math.hypot(Math.abs(v.x) - 0.082, v.y - 0.05, v.z - 0.13) < 0.024) return nose;
        if (Math.abs(v.x) > 0.07 && v.y > 0.09 && v.z < 0.0) return Math.abs(v.x) > 0.12 && v.z > -0.04 ? inner : face;
        if (v.z > 0.2 && v.y < -0.03) return muzzle;
        return face;
      }
      if (bone === 4 || bone === 6 || bone === 8 || bone === 10) return v.y < -0.375 ? hoof : leg;
      if (bone === 1) return mixC(coat, neckDark, (v.z - 0.02) * 12 + 0.3);
      if (bone === 0 && z < -0.58 && y > 0.97 && y < 1.27) return mixC(coat, rump, (-0.58 - z) * 30);
      if (bone === 0 && y < 1.0) return mixC(coat, belly, (1.0 - y) * 9);
      if (bone === 3 || bone === 5 || bone === 7 || bone === 9) return mixC(coat, leg, (0.75 - y) * 4);
      return mixC(coat, back, (y - 1.2) * 6);
  }
  // Antlers: two beams sweeping up and back from the skull, brow, bez and top tines (head bone only).
  const bone = lin(0x6b5640), tip = lin(0xcfc1a5);
  const tubes: THREE.BufferGeometry[] = [];
  for (const s of [1, -1]) {
    const pts = [
      [0.04 * s, 0.1, 0.0],
      [0.15 * s, 0.26, -0.08],
      [0.22 * s, 0.44, -0.08],
      [0.22 * s, 0.62, -0.02],
    ];
    for (let i = 0; i + 1 < pts.length; i++) tubes.push(limb(pts[i], pts[i + 1], 0.024 - i * 0.004, 0.02 - i * 0.004, 6));
    tubes.push(limb([0.06 * s, 0.14, -0.01], [0.1 * s, 0.2, 0.16], 0.015, 0.006, 5));
    tubes.push(limb(pts[1], [0.17 * s, 0.35, 0.09], 0.014, 0.005, 5));
    tubes.push(limb(pts[2], [0.31 * s, 0.6, -0.08], 0.012, 0.005, 5));
    tubes.push(limb(pts[3], [0.16 * s, 0.74, -0.02], 0.011, 0.004, 5));
    tubes.push(limb(pts[3], [0.28 * s, 0.73, 0.02], 0.011, 0.004, 5));
  }
  const ant = merge(tubes);
  ant.applyMatrix4(rest[2]);
  paint(ant, (_x, y) => mixC(bone, tip, (y - 1.95) * 4));
  const n = ant.attributes.position.count;
  ant.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4).map((_, i) => (i % 4 === 0 ? 2 : 0)), 4));
  ant.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
  const stag = mergeGeometries([hind.toNonIndexed(), ant]);
  stag.computeBoundingSphere();
  return { hind, stag };
}

/**
 * Step 81: the Sunscar's long-horned antelope, on the deer's bones (so it walks, grazes and bounds like them): a pale
 * sand coat, white belly and legs, a dark stripe low along the flank, a dark-and-white face mask, and long straight
 * horns swept back in line with the face.
 */
export function antelopeGeometry(): THREE.BufferGeometry {
  const root = new THREE.Object3D();
  const bones = deerBones();
  root.add(bones[0]);
  root.updateMatrixWorld(true);
  const rest = bones.map((b) => b.matrixWorld.clone());
  const inv = rest.map((m) => m.clone().invert());
  // The deer's shape, a little heavier in the neck, smaller-eared, with a longer tufted tail.
  const base = deerPrims().filter((_p, i) => i !== 5 && i !== 10 && i !== 11);
  base.push(
    { kind: 'cone', bone: 1, a: [0, -0.05, 0.02], b: [0, 0.45, 0.02], ra: 0.13, rb: 0.09 },
    { kind: 'ell', bone: 2, c: [0.09, 0.12, -0.03], r: [0.03, 0.075, 0.015], rot: [0, 0, -1.0], k: 0.02 },
    { kind: 'ell', bone: 2, c: [-0.09, 0.12, -0.03], r: [0.03, 0.075, 0.015], rot: [0, 0, 1.0], k: 0.02 },
    { kind: 'cone', bone: 0, a: [0, 0.16, -0.62], b: [0, -0.12, -0.74], ra: 0.035, rb: 0.03, k: 0.04 },
  );
  const prims = base.map((p) => toModel(p, rest[p.bone]));
  const coat = lin(0xc4ab86), back = lin(0xb49a74), white = lin(0xece6da), stripe = lin(0x3a2a20), mask = lin(0x2c221c);
  const hoof = lin(0x1b1511), tuft = lin(0x1f1813), nose = lin(0x201a16);
  const v = new THREE.Vector3();
  const mixC = (a: THREE.Color, b: THREE.Color, t: number): THREE.Color => a.clone().lerp(b, Math.max(0, Math.min(1, t)));
  const body = sdfGeometry(prims, {
    cell: 0.019,
    k: 0.09,
    bones: DEER_BONES.length,
    blend: 0.028,
    paint: (x, y, z, bone) => {
      v.set(x, y, z).applyMatrix4(inv[bone]);
      let c: THREE.Color;
      if (bone === 2) {
        // Face: white, with dark bands down through each eye to the jaw and a dark blaze on the nose.
        if (v.z > 0.31) c = nose;
        else if (Math.abs(Math.abs(v.x) - 0.06 + (v.z - 0.1) * 0.12) < 0.02 && v.y < 0.09 && v.z > -0.02) c = mask;
        else if (Math.abs(v.x) < 0.028 && v.y > 0.02 && v.z > 0.04 && v.z < 0.3) c = mask;
        else c = white;
      } else if (bone === 4 || bone === 6 || bone === 8 || bone === 10) c = v.y < -0.375 ? hoof : white;
      else if (bone === 3 || bone === 5) c = mixC(stripe, white, (0.72 - y) * 8);
      else if (bone === 7 || bone === 9) c = mixC(coat, white, (0.78 - y) * 6);
      else if (bone === 1) c = mixC(coat, mask, (v.z + 0.06) * 6 - 0.5);
      else if (z < -0.66) c = tuft;
      else if (y < 0.93) c = white;
      else if (y < 1.0) c = mixC(stripe, coat, (y - 0.965) * 30);
      else c = mixC(coat, back, (y - 1.2) * 6);
      return fur(x, y, z, c);
    },
  });
  // Horns: long, nearly straight, ringed near the base, swept back from the brow.
  const horn = lin(0x1d1915), hornTip = lin(0x3a3530);
  const tubes: THREE.BufferGeometry[] = [];
  for (const s of [1, -1]) {
    const a = [0.035 * s, 0.11, 0.03], m = [0.06 * s, 0.33, -0.2], b = [0.085 * s, 0.52, -0.44];
    tubes.push(limb(a, m, 0.022, 0.016, 7), limb(m, b, 0.016, 0.004, 6));
  }
  const horns = merge(tubes);
  horns.applyMatrix4(rest[2]);
  paint(horns, (_x, y) => mixC(horn, hornTip, (y - 1.95) * 3));
  const n = horns.attributes.position.count;
  horns.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4).map((_, i) => (i % 4 === 0 ? 2 : 0)), 4));
  horns.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
  const all = mergeGeometries([body.toNonIndexed(), horns]);
  all.computeBoundingSphere();
  return all;
}

/** Step 81: the desert hare: longer in the leg and ear than the rabbit, sandy, black-tipped ears, a dark tail top.
 * Step 86: `snow` gives the tundra's snow hare: white all over but for the black ear tips (a white tail top too). */
export function hareGeometry(snow = false): Record<string, THREE.BufferGeometry> {
  const fur = lin(snow ? 0xe6e8ea : 0xa48863), pale = lin(snow ? 0xf2f2f0 : 0xd8c9ad), dark = lin(0x1e1712), earTip = lin(0x17120e), earIn = lin(snow ? 0xd8c4c0 : 0xc9a48c), tailTop = lin(snow ? 0xeeeeec : 0x2a221b);
  const body = sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0.13, -0.03], r: [0.07, 0.085, 0.14] },
      { kind: 'ell', bone: 0, c: [0, 0.145, 0.08], r: [0.055, 0.07, 0.075] },
      { kind: 'ell', bone: 0, c: [0.055, 0.075, -0.07], r: [0.035, 0.065, 0.085] },
      { kind: 'ell', bone: 0, c: [-0.055, 0.075, -0.07], r: [0.035, 0.065, 0.085] },
      { kind: 'cone', bone: 0, a: [0.05, 0.016, -0.13], b: [0.05, 0.012, 0.02], ra: 0.018, rb: 0.013, k: 0.02 },
      { kind: 'cone', bone: 0, a: [-0.05, 0.016, -0.13], b: [-0.05, 0.012, 0.02], ra: 0.018, rb: 0.013, k: 0.02 },
      { kind: 'cone', bone: 0, a: [0.028, 0.11, 0.1], b: [0.028, 0.012, 0.12], ra: 0.015, rb: 0.01, k: 0.02 },
      { kind: 'cone', bone: 0, a: [-0.028, 0.11, 0.1], b: [-0.028, 0.012, 0.12], ra: 0.015, rb: 0.01, k: 0.02 },
      { kind: 'ell', bone: 0, c: [0, 0.155, -0.17], r: [0.024, 0.026, 0.022], k: 0.02 },
    ],
    { cell: 0.0045, k: 0.03, bones: 0, paint: (x, y, z) => furR(x, y, z, z < -0.15 && y > 0.16 ? tailTop : y < 0.08 ? pale : fur) },
  );
  const head = sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0.02, 0.035], r: [0.04, 0.044, 0.058] },
      { kind: 'ell', bone: 0, c: [0, 0.0, 0.078], r: [0.026, 0.027, 0.03] },
      // Very long ears, standing tall.
      { kind: 'ell', bone: 0, c: [0.022, 0.13, -0.01], r: [0.02, 0.1, 0.008], rot: [-0.2, 0, -0.14], k: 0.012 },
      { kind: 'ell', bone: 0, c: [-0.022, 0.13, -0.01], r: [0.02, 0.1, 0.008], rot: [-0.2, 0, 0.14], k: 0.012 },
    ],
    {
      cell: 0.003,
      k: 0.025,
      bones: 0,
      paint: (x, y, z) => {
        if (Math.hypot(Math.abs(x) - 0.033, y - 0.035, z - 0.052) < 0.009) return dark;
        if (z > 0.104 && y < 0.01) return dark;
        if (y > 0.2) return earTip;
        if (y > 0.07 && z > -0.002 && Math.abs(x) > 0.01) return earIn;
        return furR(x, y, z, fur);
      },
    },
  );
  return { body, head };
}

/** Step 81: the vulture: heavy brown body, pale neck ruff, bare grey-pink head, broad 2.2 m wings with fingered tips. */
function vultureGeometry(): Record<string, THREE.BufferGeometry> {
  const brown = lin(0x4b3a2b), darkB = lin(0x2c2219), ruff = lin(0xd6c8ae), skin = lin(0x9b8279), beak = lin(0x2a2622);
  const body = sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0, -0.02], r: [0.13, 0.12, 0.32] },
      { kind: 'ell', bone: 0, c: [0, 0.04, 0.25], r: [0.085, 0.07, 0.07] },
      { kind: 'cone', bone: 0, a: [0, 0.05, 0.27], b: [0, 0.07, 0.38], ra: 0.03, rb: 0.026, k: 0.02 },
      { kind: 'ell', bone: 0, c: [0, 0.075, 0.41], r: [0.036, 0.036, 0.05] },
      { kind: 'cone', bone: 0, a: [0, 0.07, 0.44], b: [0, 0.045, 0.5], ra: 0.016, rb: 0.006, k: 0.01 },
      // Short broad tail.
      { kind: 'ell', bone: 0, c: [0, -0.005, -0.4], r: [0.11, 0.015, 0.14], k: 0.04 },
    ],
    {
      cell: 0.012,
      k: 0.05,
      bones: 0,
      paint: (x, y, z) => {
        if (z > 0.455) return beak;
        if (z > 0.33) return skin;
        if (z > 0.2 && z < 0.33) return ruff;
        return fur(x, y, z, z < -0.3 ? darkB : brown);
      },
    },
  );
  // Wing: long and broad with seven fingered primaries (x out to 1.1 m).
  const out: [number, number][] = [
    [0, 0.16], [0.3, 0.2], [0.6, 0.19], [0.82, 0.15],
    [0.98, 0.12], [1.04, 0.06], [1.1, 0.03], [1.04, 0.0], [1.08, -0.04], [1.0, -0.06], [1.02, -0.11], [0.93, -0.12], [0.94, -0.17], [0.84, -0.18],
    [0.6, -0.22], [0.3, -0.22], [0, -0.16],
  ];
  const col = (x: number, z: number): THREE.Color => (x > 0.8 ? lin(0x17130f) : z < -0.12 ? lin(0x2b2119) : lin(0x4a3929));
  return { body, wingL: wingShape(out, -1, col), wingR: wingShape(out, 1, col) };
}

/** Step 81: a lizard (about 30 cm nose to tail): sandy with darker bands, splayed legs, a long tapering tail. */
function lizardGeometry(): THREE.BufferGeometry {
  const sand = lin(0xbf9461), band = lin(0x6e4e33), belly = lin(0xe0cca4), eye = lin(0x111111);
  return sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0.02, 0], r: [0.026, 0.016, 0.065] },
      { kind: 'ell', bone: 0, c: [0, 0.026, 0.085], r: [0.018, 0.013, 0.03] },
      { kind: 'cone', bone: 0, a: [0, 0.02, -0.05], b: [0, 0.008, -0.22], ra: 0.016, rb: 0.002, k: 0.015 },
      { kind: 'cone', bone: 0, a: [0.018, 0.016, 0.04], b: [0.045, 0.002, 0.06], ra: 0.006, rb: 0.004, k: 0.008 },
      { kind: 'cone', bone: 0, a: [-0.018, 0.016, 0.04], b: [-0.045, 0.002, 0.06], ra: 0.006, rb: 0.004, k: 0.008 },
      { kind: 'cone', bone: 0, a: [0.02, 0.015, -0.035], b: [0.05, 0.002, -0.06], ra: 0.007, rb: 0.004, k: 0.008 },
      { kind: 'cone', bone: 0, a: [-0.02, 0.015, -0.035], b: [-0.05, 0.002, -0.06], ra: 0.007, rb: 0.004, k: 0.008 },
    ],
    {
      cell: 0.0025,
      k: 0.012,
      bones: 0,
      paint: (x, y, z) => {
        if (Math.hypot(Math.abs(x) - 0.014, y - 0.03, z - 0.095) < 0.004) return eye;
        if (y < 0.012) return belly;
        return furR(x, y, z, Math.sin(z * 70) > 0.55 ? band : sand);
      },
    },
  );
}

export function rabbitGeometry(): Record<string, THREE.BufferGeometry> {
  const fur = lin(0x6f604f), pale = lin(0xa89a86), white = lin(0xeee8dc), dark = lin(0x1e1712), earTip = lin(0x3a2e24), earIn = lin(0xb89a86);
  const body = sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0.11, -0.03], r: [0.075, 0.085, 0.12] },
      { kind: 'ell', bone: 0, c: [0, 0.12, 0.06], r: [0.06, 0.07, 0.07] },
      // Folded hind legs and long feet, front paws.
      { kind: 'ell', bone: 0, c: [0.055, 0.06, -0.06], r: [0.035, 0.055, 0.075] },
      { kind: 'ell', bone: 0, c: [-0.055, 0.06, -0.06], r: [0.035, 0.055, 0.075] },
      { kind: 'cone', bone: 0, a: [0.05, 0.015, -0.1], b: [0.05, 0.012, 0.02], ra: 0.018, rb: 0.014, k: 0.02 },
      { kind: 'cone', bone: 0, a: [-0.05, 0.015, -0.1], b: [-0.05, 0.012, 0.02], ra: 0.018, rb: 0.014, k: 0.02 },
      { kind: 'cone', bone: 0, a: [0.028, 0.09, 0.08], b: [0.028, 0.012, 0.095], ra: 0.015, rb: 0.011, k: 0.02 },
      { kind: 'cone', bone: 0, a: [-0.028, 0.09, 0.08], b: [-0.028, 0.012, 0.095], ra: 0.015, rb: 0.011, k: 0.02 },
      // Scut.
      { kind: 'ell', bone: 0, c: [0, 0.135, -0.15], r: [0.028, 0.028, 0.022], k: 0.02 },
    ],
    { cell: 0.0045, k: 0.03, bones: 0, paint: (x, y, z) => furR(x, y, z, z < -0.135 && y > 0.1 ? white : y < 0.065 ? pale : fur) },
  );
  const head = sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0.02, 0.035], r: [0.042, 0.045, 0.055] },
      { kind: 'ell', bone: 0, c: [0, 0.0, 0.075], r: [0.028, 0.028, 0.03] },
      // Long ears, laid back a little.
      { kind: 'ell', bone: 0, c: [0.02, 0.1, -0.005], r: [0.016, 0.07, 0.008], rot: [-0.35, 0, -0.12], k: 0.012 },
      { kind: 'ell', bone: 0, c: [-0.02, 0.1, -0.005], r: [0.016, 0.07, 0.008], rot: [-0.35, 0, 0.12], k: 0.012 },
    ],
    {
      cell: 0.003,
      k: 0.025,
      bones: 0,
      paint: (x, y, z) => {
        if (Math.hypot(Math.abs(x) - 0.034, y - 0.035, z - 0.05) < 0.0085) return dark;
        if (z > 0.102 && y < 0.01) return dark;
        if (y > 0.14) return earTip;
        if (y > 0.06 && z > 0.0 && Math.abs(x) > 0.008) return earIn;
        return furR(x, y, z, fur);
      },
    },
  );
  return { body, head };
}

function crowGeometry(): Record<string, THREE.BufferGeometry> {
  const black = lin(0x0c0d0f), beak = lin(0x080809), sheen = lin(0x121620);
  const body = sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0, -0.01], r: [0.052, 0.056, 0.15] },
      { kind: 'ell', bone: 0, c: [0, 0.03, 0.14], r: [0.035, 0.037, 0.046] },
      { kind: 'cone', bone: 0, a: [0, 0.027, 0.165], b: [0, 0.012, 0.255], ra: 0.02, rb: 0.004, k: 0.012 },
      // Folded wings along the sides (the flat wings only show in flight).
      { kind: 'ell', bone: 0, c: [0.045, 0.025, -0.05], r: [0.022, 0.045, 0.15], rot: [0.12, 0, 0], k: 0.02 },
      { kind: 'ell', bone: 0, c: [-0.045, 0.025, -0.05], r: [0.022, 0.045, 0.15], rot: [0.12, 0, 0], k: 0.02 },
      // Tail.
      { kind: 'ell', bone: 0, c: [0, 0.0, -0.2], r: [0.045, 0.008, 0.09], k: 0.03 },
    ],
    { cell: 0.006, k: 0.04, bones: 0, paint: (_x, y, z) => (z > 0.175 ? beak : y > 0.03 ? sheen : black) },
  );
  // Wing: broad with fingered tips (x out to 0.46 m).
  const out: [number, number][] = [
    [0, 0.07],
    [0.14, 0.09],
    [0.28, 0.07],
    [0.38, 0.04],
    [0.46, 0.0],
    [0.43, -0.03],
    [0.45, -0.05],
    [0.4, -0.07],
    [0.41, -0.1],
    [0.34, -0.1],
    [0.22, -0.1],
    [0.1, -0.09],
    [0, -0.06],
  ];
  const col = (x: number): THREE.Color => (x > 0.33 ? lin(0x0e0f12) : lin(0x17181c));
  // Legs: their own part, tucked away (hidden) in flight.
  const legs = paint(merge([limb([0.02, -0.035, 0.0], [0.02, -0.12, 0.01], 0.007, 0.005, 5), limb([-0.02, -0.035, 0.0], [-0.02, -0.12, 0.01], 0.007, 0.005, 5)]), () => beak);
  return { body, legs, wingL: wingShape(out, -1, col), wingR: wingShape(out, 1, col) };
}

/** A butterfly's wings: one painted quad each (5 cm), root at the body; the right wing, and the left mirrored. */
function butterflyGeometry(): Record<string, THREE.BufferGeometry> {
  const wing = (side: 1 | -1): THREE.BufferGeometry => {
    const g = new THREE.PlaneGeometry(0.05, 0.05);
    g.rotateX(-Math.PI / 2);
    g.translate(0.025, 0, 0);
    if (side < 0) g.scale(-1, 1, 1);
    return g;
  };
  const body = paint(
    merge([blob(0.0035, 0.0035, 0.016, [0, 0, -0.004], 6), blob(0.003, 0.003, 0.003, [0, 0.001, 0.014], 5), limb([0.001, 0.002, 0.015], [0.006, 0.006, 0.03], 0.0006, 0.0005, 3), limb([-0.001, 0.002, 0.015], [-0.006, 0.006, 0.03], 0.0006, 0.0005, 3)]),
    () => lin(0x1a1613),
  );
  return { wingL: wing(-1), wingR: wing(1), body };
}

/**
 * The wing pattern, painted once at start on a canvas: forewing and rounded hindwing, a dark border with pale spots,
 * veins, and an eye spot on the hindwing. Pale parts take the butterfly's colour (instance tint), dark parts stay dark.
 * Canvas left edge = the wing root; top = towards the tail, bottom = towards the head.
 */
function butterflyTexture(): THREE.Texture {
  const S2 = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S2;
  const g = cv.getContext('2d')!;
  const shape = (): void => {
    g.beginPath();
    // Forewing (head side, lower half): leading edge out to a pointed tip, outer edge, trailing edge back.
    g.moveTo(6, 134);
    g.bezierCurveTo(60, 200, 150, 250, 238, 236);
    g.bezierCurveTo(250, 200, 236, 160, 200, 140);
    g.bezierCurveTo(140, 128, 60, 126, 8, 128);
    // Hindwing (tail side, upper half): a rounded lobe.
    g.bezierCurveTo(70, 124, 170, 118, 190, 80);
    g.bezierCurveTo(200, 40, 150, 6, 100, 12);
    g.bezierCurveTo(50, 20, 14, 80, 6, 122);
    g.closePath();
  };
  g.clearRect(0, 0, S2, S2);
  shape();
  g.fillStyle = '#ffffff';
  g.fill();
  g.save();
  shape();
  g.clip();
  // Dark border and root.
  g.lineWidth = 26;
  g.strokeStyle = '#1c1714';
  shape();
  g.stroke();
  const root = g.createRadialGradient(0, 128, 4, 0, 128, 70);
  root.addColorStop(0, 'rgba(40,30,25,0.95)');
  root.addColorStop(1, 'rgba(40,30,25,0)');
  g.fillStyle = root;
  g.fillRect(0, 0, S2, S2);
  // Veins.
  g.strokeStyle = 'rgba(30,24,20,0.7)';
  g.lineWidth = 2.2;
  for (const [x, y] of [[230, 228], [215, 190], [200, 150], [150, 236], [90, 214], [185, 84], [160, 30], [110, 14], [60, 30]]) {
    g.beginPath();
    g.moveTo(6, 128);
    g.quadraticCurveTo((x as number) * 0.5, 128 + ((y as number) - 128) * 0.25, x as number, y as number);
    g.stroke();
  }
  // Pale spots in the forewing's border; an eye spot on the hindwing.
  g.fillStyle = '#f2eee6';
  for (const [x, y, r] of [[226, 214, 6], [210, 226, 5], [232, 190, 5], [196, 236, 4]]) {
    g.beginPath();
    g.arc(x as number, y as number, r as number, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#16110e';
  g.beginPath();
  g.arc(150, 50, 15, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#e8d9b0';
  g.beginPath();
  g.arc(150, 50, 9, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#2a4a8a';
  g.beginPath();
  g.arc(150, 50, 5, 0, Math.PI * 2);
  g.fill();
  g.restore();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}


// ---------------------------------------------------------------------------------------------- step 92: the Ashlands

/**
 * A black lizard (about 22 cm nose to tail): sooty black and charcoal with a faint pale speckle, a dull orange throat
 * and belly, short splayed legs, a stubbier tail than the desert lizard's.
 */
function blackLizardGeometry(): THREE.BufferGeometry {
  const black = lin(0x141312), coal = lin(0x2a2826), speck = lin(0x3c3a36), throat = lin(0x8a4a22), eye = lin(0x050505);
  return sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0.018, 0], r: [0.022, 0.014, 0.052] },
      { kind: 'ell', bone: 0, c: [0, 0.022, 0.068], r: [0.016, 0.012, 0.026] },
      { kind: 'cone', bone: 0, a: [0, 0.017, -0.04], b: [0, 0.007, -0.15], ra: 0.014, rb: 0.002, k: 0.013 },
      { kind: 'cone', bone: 0, a: [0.016, 0.014, 0.032], b: [0.04, 0.002, 0.05], ra: 0.006, rb: 0.004, k: 0.008 },
      { kind: 'cone', bone: 0, a: [-0.016, 0.014, 0.032], b: [-0.04, 0.002, 0.05], ra: 0.006, rb: 0.004, k: 0.008 },
      { kind: 'cone', bone: 0, a: [0.018, 0.013, -0.028], b: [0.045, 0.002, -0.05], ra: 0.007, rb: 0.004, k: 0.008 },
      { kind: 'cone', bone: 0, a: [-0.018, 0.013, -0.028], b: [-0.045, 0.002, -0.05], ra: 0.007, rb: 0.004, k: 0.008 },
    ],
    {
      cell: 0.0022,
      k: 0.011,
      bones: 0,
      paint: (x, y, z) => {
        if (Math.hypot(Math.abs(x) - 0.012, y - 0.026, z - 0.077) < 0.0035) return eye;
        if (y < 0.011 && z > -0.04) return throat;
        const n = Math.sin(x * 900 + z * 610) * Math.sin(z * 470 - y * 830);
        return furR(x, y, z, n > 0.9 ? speck : Math.sin(z * 55) > 0.4 ? coal : black);
      },
    },
  );
}

/**
 * The ash moth's wings, painted once at start: a broad, blunt forewing and a small rounded hindwing, ash grey mottled
 * with darker bars and a soft sooty edge; dusty pale towards the root. Same layout as the butterfly's canvas.
 */
function mothTexture(): THREE.Texture {
  const S2 = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S2;
  const g = cv.getContext('2d')!;
  const shape = (): void => {
    g.beginPath();
    g.moveTo(6, 132);
    g.bezierCurveTo(70, 176, 150, 222, 228, 214);
    g.bezierCurveTo(244, 190, 232, 156, 196, 140);
    g.bezierCurveTo(140, 130, 60, 128, 8, 128);
    g.bezierCurveTo(60, 120, 130, 112, 150, 86);
    g.bezierCurveTo(160, 56, 120, 30, 80, 38);
    g.bezierCurveTo(40, 48, 14, 90, 6, 124);
    g.closePath();
  };
  g.clearRect(0, 0, S2, S2);
  shape();
  g.fillStyle = '#9a958c';
  g.fill();
  g.save();
  shape();
  g.clip();
  // Mottling: many soft dark and pale dabs.
  let seed = 7;
  const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 260; i++) {
    const x = rnd() * S2, y = rnd() * S2, r = 2 + rnd() * 7;
    g.fillStyle = rnd() < 0.55 ? `rgba(48,44,40,${0.25 + rnd() * 0.35})` : `rgba(205,200,190,${0.2 + rnd() * 0.3})`;
    g.beginPath();
    g.ellipse(x, y, r * 1.6, r, 0.5, 0, Math.PI * 2);
    g.fill();
  }
  // Two dark zigzag bars across the forewing.
  g.strokeStyle = 'rgba(30,27,24,0.75)';
  g.lineWidth = 5;
  for (const k of [0.45, 0.75]) {
    g.beginPath();
    for (let t = 0; t <= 1.001; t += 0.125) {
      const x = 30 + k * 190 + Math.sin(t * 25) * 6, y = 132 + t * 90;
      if (t === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  // Sooty edge.
  g.lineWidth = 16;
  g.strokeStyle = 'rgba(40,36,33,0.7)';
  shape();
  g.stroke();
  g.restore();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
/** The ash moth: about 6 cm across, dusty grey. */
const ASHMOTH_SCALE = 1.25;

// ---------------------------------------------------------------------------------------------- step 83: jungle

/** A macaw-like parrot (about 80 cm with its long tail): scarlet, wings banded yellow and blue, pale hooked beak. */
function parrotGeometry(): Record<string, THREE.BufferGeometry> {
  const red = lin(0xc4211b), deep = lin(0x8e1712), beak = lin(0xe6ddc8), face = lin(0xf1ece2), blue = lin(0x1f4fb0), yellow = lin(0xe7b829);
  const body = sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0, -0.01], r: [0.05, 0.058, 0.13] },
      { kind: 'ell', bone: 0, c: [0, 0.035, 0.12], r: [0.038, 0.042, 0.045] },
      { kind: 'cone', bone: 0, a: [0, 0.03, 0.15], b: [0, 0.0, 0.2], ra: 0.022, rb: 0.006, k: 0.012 },
      { kind: 'ell', bone: 0, c: [0.044, 0.02, -0.04], r: [0.022, 0.045, 0.13], rot: [0.1, 0, 0], k: 0.02 },
      { kind: 'ell', bone: 0, c: [-0.044, 0.02, -0.04], r: [0.022, 0.045, 0.13], rot: [0.1, 0, 0], k: 0.02 },
      // The long pointed tail.
      { kind: 'ell', bone: 0, c: [0, -0.01, -0.33], r: [0.03, 0.007, 0.22], k: 0.03 },
    ],
    {
      cell: 0.006,
      k: 0.04,
      bones: 0,
      paint: (x, y, z) => {
        if (z > 0.155) return beak;
        if (z > 0.11 && Math.abs(x) > 0.02 && y > 0.015) return face;
        if (z < -0.2) return z < -0.4 ? blue : red;
        if (Math.abs(x) > 0.035 && y > 0.0) return z < -0.08 ? blue : yellow;
        return y > 0.03 ? red : deep;
      },
    },
  );
  const out: [number, number][] = [[0, 0.06], [0.12, 0.08], [0.24, 0.06], [0.34, 0.03], [0.42, -0.02], [0.38, -0.06], [0.3, -0.09], [0.18, -0.1], [0.08, -0.09], [0, -0.06]];
  const col = (x: number): THREE.Color => (x > 0.26 ? blue : x > 0.13 ? yellow : red);
  const legs = paint(merge([limb([0.02, -0.035, 0.0], [0.02, -0.1, 0.01], 0.008, 0.006, 5), limb([-0.02, -0.035, 0.0], [-0.02, -0.1, 0.01], 0.008, 0.006, 5)]), () => lin(0x3a3a3a));
  return { body, legs, wingL: wingShape(out, -1, col), wingR: wingShape(out, 1, col) };
}

/** A small dark monkey (body about 45 cm, long tail held up in a curl): brown-black fur, pale face and chest. */
function monkeyGeometry(): Record<string, THREE.BufferGeometry> {
  const furC = lin(0x3a2c21), dark = lin(0x1d1611), pale = lin(0xc6ad8e);
  const body = sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0.3, 0.0], r: [0.085, 0.09, 0.19], rot: [0.12, 0, 0] },
      { kind: 'ell', bone: 0, c: [0, 0.33, 0.13], r: [0.08, 0.085, 0.08] },
      // Arms (front, longer) and legs, down to the hands and feet on the ground.
      { kind: 'cone', bone: 0, a: [0.06, 0.32, 0.14], b: [0.07, 0.015, 0.18], ra: 0.026, rb: 0.018, k: 0.02 },
      { kind: 'cone', bone: 0, a: [-0.06, 0.32, 0.14], b: [-0.07, 0.015, 0.18], ra: 0.026, rb: 0.018, k: 0.02 },
      { kind: 'cone', bone: 0, a: [0.06, 0.27, -0.13], b: [0.07, 0.015, -0.12], ra: 0.032, rb: 0.02, k: 0.02 },
      { kind: 'cone', bone: 0, a: [-0.06, 0.27, -0.13], b: [-0.07, 0.015, -0.12], ra: 0.032, rb: 0.02, k: 0.02 },
      // Tail: up from the rump and curling over.
      { kind: 'cone', bone: 0, a: [0, 0.32, -0.17], b: [0, 0.5, -0.32], ra: 0.022, rb: 0.016, k: 0.02 },
      { kind: 'cone', bone: 0, a: [0, 0.5, -0.32], b: [0, 0.62, -0.22], ra: 0.016, rb: 0.01, k: 0.02 },
    ],
    { cell: 0.006, k: 0.03, bones: 0, paint: (x, y, z) => furR(x, y, z, y < 0.27 && z > 0.06 && Math.abs(x) < 0.05 ? pale : y < 0.1 ? dark : furC) },
  );
  const head = sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0.03, 0.04], r: [0.06, 0.06, 0.058] },
      { kind: 'ell', bone: 0, c: [0, 0.01, 0.09], r: [0.036, 0.03, 0.025] },
      { kind: 'ell', bone: 0, c: [0.058, 0.04, 0.03], r: [0.016, 0.02, 0.01], k: 0.01 },
      { kind: 'ell', bone: 0, c: [-0.058, 0.04, 0.03], r: [0.016, 0.02, 0.01], k: 0.01 },
    ],
    {
      cell: 0.0035,
      k: 0.02,
      bones: 0,
      paint: (x, y, z) => {
        if (Math.hypot(Math.abs(x) - 0.022, y - 0.04, z - 0.092) < 0.009) return dark;
        if (z > 0.07) return pale;
        return furR(x, y, z, furC);
      },
    },
  );
  return { body, head };
}

/** A tree frog (about 7 cm): bright green back, yellow belly, red eyes, legs folded under. */
function frogGeometry(marsh = false): THREE.BufferGeometry {
  // (Step 90: the marsh frog: olive-brown back with dark blotches, a muddy pale belly, golden-brown eyes.)
  const green = lin(marsh ? 0x5b5634 : 0x3aa53a), belly = lin(marsh ? 0xa89a70 : 0xe2d25a), eye = lin(marsh ? 0x8a6524 : 0xc21e14), blue = lin(marsh ? 0x3f3a24 : 0x2d5aa6);
  return sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0.022, 0], r: [0.024, 0.017, 0.034] },
      { kind: 'ell', bone: 0, c: [0, 0.03, 0.028], r: [0.021, 0.014, 0.018] },
      { kind: 'ell', bone: 0, c: [0.014, 0.04, 0.032], r: [0.007, 0.007, 0.007], k: 0.004 },
      { kind: 'ell', bone: 0, c: [-0.014, 0.04, 0.032], r: [0.007, 0.007, 0.007], k: 0.004 },
      { kind: 'ell', bone: 0, c: [0.024, 0.012, -0.018], r: [0.011, 0.01, 0.02], k: 0.008 },
      { kind: 'ell', bone: 0, c: [-0.024, 0.012, -0.018], r: [0.011, 0.01, 0.02], k: 0.008 },
      { kind: 'cone', bone: 0, a: [0.018, 0.014, 0.02], b: [0.024, 0.002, 0.036], ra: 0.004, rb: 0.003, k: 0.005 },
      { kind: 'cone', bone: 0, a: [-0.018, 0.014, 0.02], b: [-0.024, 0.002, 0.036], ra: 0.004, rb: 0.003, k: 0.005 },
    ],
    {
      cell: 0.0012,
      k: 0.008,
      bones: 0,
      paint: (x, y, z) => {
        if (Math.hypot(Math.abs(x) - 0.014, y - 0.042, z - 0.035) < 0.006) return eye;
        if (y < 0.014) return belly;
        if (Math.abs(x) > 0.02 && y < 0.024) return blue;
        if (marsh && Math.sin(x * 900) * Math.sin(z * 700 + 1.3) > 0.55) return blue;
        return green;
      },
    },
  );
}

// ---------------------------------------------------------------------------------------------- step 85: savanna

/**
 * The savanna's zebra, on the deer's bones (drawn 1.2-1.34 times the deer's size, so about 1.3 m at the shoulder): a
 * stockier neck with a short upright mane, rounder ears, a tufted tail; bold black stripes on white (upright on the body,
 * bending back over the haunches, ringed on the legs and round the neck), a white belly and a dark muzzle.
 */
export function zebraGeometry(): THREE.BufferGeometry {
  const root = new THREE.Object3D();
  const bones = deerBones();
  root.add(bones[0]);
  root.updateMatrixWorld(true);
  const rest = bones.map((b) => b.matrixWorld.clone());
  const inv = rest.map((m) => m.clone().invert());
  const base = deerPrims().filter((_p, i) => i !== 5 && i !== 10 && i !== 11);
  base.push(
    // A thicker neck, an upright mane along its top, rounder ears and a long thin tail with a tuft.
    { kind: 'cone', bone: 1, a: [0, -0.08, 0.0], b: [0, 0.48, 0.0], ra: 0.16, rb: 0.1 },
    { kind: 'ell', bone: 1, c: [0, 0.22, -0.1], r: [0.025, 0.32, 0.06], k: 0.03 },
    { kind: 'ell', bone: 2, c: [0.08, 0.15, -0.03], r: [0.035, 0.075, 0.02], rot: [0, 0, -0.5], k: 0.02 },
    { kind: 'ell', bone: 2, c: [-0.08, 0.15, -0.03], r: [0.035, 0.075, 0.02], rot: [0, 0, 0.5], k: 0.02 },
    { kind: 'cone', bone: 0, a: [0, 0.16, -0.62], b: [0, -0.2, -0.72], ra: 0.03, rb: 0.02, k: 0.03 },
    { kind: 'ell', bone: 0, c: [0, -0.3, -0.73], r: [0.035, 0.09, 0.035], k: 0.02 },
  );
  const prims = base.map((p) => toModel(p, rest[p.bone]));
  const white = lin(0xe9e4d8), black = lin(0x151311), muzzle = lin(0x1c1816), hoof = lin(0x141210);
  const v = new THREE.Vector3();
  const band = (t: number, w = 0.42): boolean => Math.sin(t) > w - 0.4;
  const body = sdfGeometry(prims, {
    cell: 0.019,
    k: 0.09,
    bones: DEER_BONES.length,
    blend: 0.028,
    paint: (x, y, z, bone) => {
      v.set(x, y, z).applyMatrix4(inv[bone]);
      let stripe: boolean;
      if (bone === 2) {
        if (v.z > 0.24) return muzzle;
        stripe = band(v.z * 70 + Math.abs(v.x) * 20, 0.5);
      } else if (bone === 1) stripe = v.z < -0.07 ? band(v.y * 40, 0.3) : band(v.y * 34 - v.z * 6);
      else if (bone === 4 || bone === 6 || bone === 8 || bone === 10) {
        if (v.y < -0.4) return hoof;
        stripe = band(v.y * 46);
      } else if (bone === 3 || bone === 5 || bone === 7 || bone === 9) stripe = band(v.y * 30 + v.z * 8);
      else if (z < -0.68) return black;
      else if (y < 0.92) return white;
      // Body: upright stripes, swinging back to slant over the rump; wider apart toward the belly.
      else stripe = band(z * 26 + Math.max(0, -z - 0.25) * (y - 1.0) * 40 + Math.sin(y * 9) * 0.8, 0.35 + (1.05 - y) * 0.9);
      return fur(x, y, z, stripe ? black : white);
    },
  });
  body.computeBoundingSphere();
  return body;
}

/**
 * The ostrich (about 2.3 m to the top of its head): a big round body of black plumes with white wing and tail plumes,
 * a long bare grey-pink neck (its own part, bending down to feed) and long bare legs (one part each, swinging).
 */
function ostrichGeometry(): Record<string, THREE.BufferGeometry> {
  const black = lin(0x1a1716), plume = lin(0xe8e2d6), skin = lin(0xb59a92), beak = lin(0xc9b48e), eye = lin(0x101010), thigh = lin(0xc49d93);
  const body = sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 1.2, 0], r: [0.3, 0.28, 0.45] },
      { kind: 'ell', bone: 0, c: [0, 1.3, -0.38], r: [0.22, 0.2, 0.18], rot: [-0.6, 0, 0], k: 0.06 },
      { kind: 'ell', bone: 0, c: [0.27, 1.23, -0.05], r: [0.07, 0.17, 0.33], rot: [0.2, 0, 0], k: 0.05 },
      { kind: 'ell', bone: 0, c: [-0.27, 1.23, -0.05], r: [0.07, 0.17, 0.33], rot: [0.2, 0, 0], k: 0.05 },
      { kind: 'ell', bone: 0, c: [0, 1.32, 0.33], r: [0.13, 0.13, 0.12], k: 0.06 },
    ],
    {
      cell: 0.02,
      k: 0.07,
      bones: 0,
      paint: (x, y, z) => furR(x, y, z, z < -0.42 && y > 1.22 ? plume : Math.abs(x) > 0.24 && z < 0.05 && y > 1.12 ? plume : black),
    },
  );
  // Neck and head, from the base of the neck (the part's origin) up and a little forward.
  const neck = sdfGeometry(
    [
      { kind: 'cone', bone: 0, a: [0, 0, 0], b: [0, 0.78, 0.12], ra: 0.075, rb: 0.035, k: 0.03 },
      { kind: 'ell', bone: 0, c: [0, 0.82, 0.15], r: [0.055, 0.05, 0.07], k: 0.03 },
      { kind: 'cone', bone: 0, a: [0, 0.81, 0.2], b: [0, 0.79, 0.29], ra: 0.028, rb: 0.01, k: 0.01 },
    ],
    {
      cell: 0.007,
      k: 0.025,
      bones: 0,
      paint: (x, y, z) => {
        if (z > 0.205) return beak;
        if (Math.hypot(Math.abs(x) - 0.04, y - 0.84, z - 0.17) < 0.014) return eye;
        return furR(x, y, z, y < 0.1 ? black : skin);
      },
    },
  );
  // A leg from the hip (origin) down to the two-toed foot.
  const leg = (): THREE.BufferGeometry =>
    paint(merge([limb([0, 0, 0], [0, -0.42, 0.06], 0.075, 0.05, 8), limb([0, -0.42, 0.06], [0, -1.05, -0.02], 0.035, 0.028, 7), blob(0.045, 0.025, 0.09, [0, -1.075, 0.06], 8)]), (_x, y) => (y > -0.4 ? thigh : skin));
  return { body, neck, legL: leg(), legR: leg() };
}

/** The glossy starling: the crow's shape, smaller (scaled in the drawing) and tinted iridescent blue-green. */
const STARLING_TINT = new THREE.Color(0.12, 0.42, 0.55);
const STARLING_SCALE = 0.55;

/** Ostriches stride: legs swing from the hip (scissoring), the body bobs, the neck dips to feed and lifts alert. */
const poseOstrich: Pose = (a, frame, out, time) => {
  const moving = Math.min(1, a.speed / 1.0);
  const ph = a.gait * Math.PI * 2;
  const run = Math.min(1, Math.max(0, (a.speed - 2.5) / 4));
  const bob = moving * (0.02 + 0.05 * run) * Math.abs(Math.sin(ph));
  out[0].copy(frame).multiply(T.makeTranslation(0, bob, 0)).multiply(Rm.makeRotationAxis(X, run * 0.15));
  const feed = a.state === GRAZE ? Math.max(0, a.head) : 0;
  const alert = a.state === ALERT ? 1 : 0;
  // Neck: forward and down to peck (pecking now and then), upright when alert, stretched forward running.
  const peck = feed > 0.5 ? 0.08 * Math.max(0, Math.sin(time * 5 + a.id)) : 0;
  joint(out[1], out[0], 0, 1.36, 0.36, feed * 1.9 + peck + run * 0.55 - alert * 0.12);
  const amp = moving * (0.35 + 0.45 * run);
  joint(out[2], out[0], 0.13, 1.08, 0.02, -amp * Math.sin(ph));
  joint(out[3], out[0], -0.13, 1.08, 0.02, amp * Math.sin(ph));
};

// ---------------------------------------------------------------------------------------------- step 86: tundra

/** Ravens: the crow's shape, a third bigger (a heavier bill and wedge tail read the same at game distance). */
const RAVEN_SCALE = 1.35;
/** Ptarmigan are drawn a little smaller than their shape's crow-sized wings. */
const PTARMIGAN_SCALE = 0.8;

/**
 * The caribou, on the deer's bones (drawn 1.08-1.22 times the deer's size): heavier in the body and neck, short ears and
 * tail, a shaggy pale mane hanging under the throat, broad hooves; a grey-brown coat with a cream neck and mane, a
 * white rump and belly line and dark legs; and big swept-back antlers with a flattened brow tine over the face (both
 * sexes carry them).
 */
export function caribouGeometry(): THREE.BufferGeometry {
  const root = new THREE.Object3D();
  const bones = deerBones();
  root.add(bones[0]);
  root.updateMatrixWorld(true);
  const rest = bones.map((b) => b.matrixWorld.clone());
  const inv = rest.map((m) => m.clone().invert());
  const base = deerPrims().filter((_p, i) => i !== 5 && i !== 10 && i !== 11);
  base.push(
    // A heavier barrel and neck, the throat mane, short ears, a stub tail.
    { kind: 'ell', bone: 0, c: [0, -0.04, -0.05], r: [0.22, 0.24, 0.38] },
    { kind: 'cone', bone: 1, a: [0, -0.08, 0.0], b: [0, 0.46, 0.02], ra: 0.17, rb: 0.1 },
    { kind: 'ell', bone: 1, c: [0, 0.08, 0.12], r: [0.08, 0.24, 0.1], k: 0.04 },
    { kind: 'ell', bone: 2, c: [0.085, 0.12, -0.04], r: [0.028, 0.06, 0.015], rot: [0, 0, -0.9], k: 0.02 },
    { kind: 'ell', bone: 2, c: [-0.085, 0.12, -0.04], r: [0.028, 0.06, 0.015], rot: [0, 0, 0.9], k: 0.02 },
    { kind: 'ell', bone: 0, c: [0, 0.12, -0.66], r: [0.05, 0.05, 0.05], k: 0.04 },
  );
  const prims = base.map((p) => toModel(p, rest[p.bone]));
  const coat = lin(0x6e6052), back = lin(0x574a3e), cream = lin(0xd9d0c0), white = lin(0xe6e1d8), leg = lin(0x3a3029), hoof = lin(0x1a1613);
  const face = lin(0x4e4238), nose = lin(0x2a2420), muzzle = lin(0x8f8576);
  const v = new THREE.Vector3();
  const mixC = (a: THREE.Color, b: THREE.Color, t: number): THREE.Color => a.clone().lerp(b, Math.max(0, Math.min(1, t)));
  const body = sdfGeometry(prims, {
    cell: 0.019,
    k: 0.09,
    bones: DEER_BONES.length,
    blend: 0.028,
    paint: (x, y, z, bone) => {
      v.set(x, y, z).applyMatrix4(inv[bone]);
      let c: THREE.Color;
      if (bone === 2) c = v.z > 0.31 ? nose : v.z > 0.2 && v.y < -0.02 ? muzzle : face;
      else if (bone === 4 || bone === 6 || bone === 8 || bone === 10) c = v.y < -0.39 ? hoof : v.y < -0.33 ? white : leg;
      else if (bone === 3 || bone === 5 || bone === 7 || bone === 9) c = mixC(coat, leg, (0.8 - y) * 4);
      else if (bone === 1) c = mixC(coat, cream, (v.z + 0.02) * 9 + 0.5);
      else if (z < -0.6) c = white;
      else if (y < 0.93) c = mixC(coat, white, (0.93 - y) * 14);
      else c = mixC(coat, back, (y - 1.18) * 6);
      return fur(x, y, z, c);
    },
  });
  // Antlers: long beams sweeping back and up then forward at the tips, a few tines, and one flattened brow tine
  // reaching forward over the face (head bone only).
  const bone = lin(0x6f5d48), tip = lin(0xd6cbb4);
  const tubes: THREE.BufferGeometry[] = [];
  for (const s of [1, -1]) {
    const pts = [
      [0.04 * s, 0.1, -0.01],
      [0.12 * s, 0.3, -0.16],
      [0.2 * s, 0.55, -0.22],
      [0.25 * s, 0.78, -0.12],
      [0.22 * s, 0.9, 0.04],
    ];
    for (let i = 0; i + 1 < pts.length; i++) tubes.push(limb(pts[i], pts[i + 1], 0.032 - i * 0.004, 0.028 - i * 0.004, 6));
    tubes.push(limb(pts[1], [0.2 * s, 0.42, -0.05], 0.017, 0.007, 5));
    tubes.push(limb(pts[3], [0.34 * s, 0.86, -0.2], 0.015, 0.006, 5));
    tubes.push(limb(pts[3], [0.3 * s, 0.94, -0.02], 0.014, 0.006, 5));
    tubes.push(limb(pts[4], [0.16 * s, 0.98, 0.1], 0.014, 0.006, 5));
  }
  // The shovel: one broad flat brow tine forward over the nose (on one side, as caribou carry it).
  tubes.push(blob(0.05, 0.012, 0.07, [0.03, 0.2, 0.16], 8));
  tubes.push(limb([0.04, 0.12, 0.0], [0.03, 0.2, 0.12], 0.014, 0.012, 5));
  const ant = merge(tubes);
  ant.applyMatrix4(rest[2]);
  paint(ant, (_x, y) => mixC(bone, tip, (y - 1.95) * 3));
  const n = ant.attributes.position.count;
  ant.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4).map((_, i) => (i % 4 === 0 ? 2 : 0)), 4));
  ant.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
  const out = mergeGeometries([body.toNonIndexed(), ant]);
  out.computeBoundingSphere();
  return out;
}

/**
 * The ptarmigan: a plump ground bird in white winter plumage, a short black bill, a black tail band and a red comb
 * over the eye; feathered feet. White wings with dark shafts (seen when the flock bursts up).
 */
function ptarmiganGeometry(): Record<string, THREE.BufferGeometry> {
  const white = lin(0xeeeeec), shade = lin(0xd4d4d2), black = lin(0x101010), comb = lin(0xb3261c);
  const body = sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0.0, -0.01], r: [0.075, 0.07, 0.13] },
      { kind: 'ell', bone: 0, c: [0, 0.05, 0.1], r: [0.042, 0.042, 0.048] },
      { kind: 'cone', bone: 0, a: [0, 0.045, 0.14], b: [0, 0.036, 0.168], ra: 0.012, rb: 0.004, k: 0.008 },
      { kind: 'ell', bone: 0, c: [0, 0.015, -0.15], r: [0.05, 0.012, 0.06], k: 0.03 },
    ],
    {
      cell: 0.005,
      k: 0.035,
      bones: 0,
      paint: (x, y, z) => {
        if (z > 0.138) return black;
        if (Math.abs(y - 0.07) < 0.008 && Math.abs(Math.abs(x) - 0.03) < 0.012 && z > 0.09 && z < 0.12) return comb;
        if (z < -0.16) return black;
        return furR(x, y, z, y < -0.03 ? shade : white);
      },
    },
  );
  const out: [number, number][] = [
    [0, 0.06],
    [0.12, 0.07],
    [0.24, 0.05],
    [0.3, 0.0],
    [0.27, -0.05],
    [0.16, -0.08],
    [0.05, -0.08],
    [0, -0.05],
  ];
  const col = (x: number): THREE.Color => (x > 0.22 ? lin(0xbcbcba) : lin(0xf0f0ee));
  const legs = paint(merge([limb([0.02, -0.04, 0.0], [0.02, -0.085, 0.01], 0.011, 0.009, 5), limb([-0.02, -0.04, 0.0], [-0.02, -0.085, 0.01], 0.011, 0.009, 5)]), () => white);
  return { body, legs, wingL: wingShape(out, -1, col), wingR: wingShape(out, 1, col) };
}

/** Step 83: the big blue morpho (wings about 15 cm): the butterfly's painted wings, tinted electric blue, scaled up. */
const MORPHO_BLUE = new THREE.Color(0.05, 0.35, 1.3);
const MORPHO_SCALE = 2.4;
/** Fireflies: a tiny glowing bead (the bloom does the rest), blinking. */
function fireflyGeometry(): THREE.BufferGeometry {
  return new THREE.SphereGeometry(0.06, 6, 4);
}

// ---------------------------------------------------------------------------------------------- step 90: the swamp

/**
 * The grey heron (about 0.95 m tall standing, wings 1.7 m across), feet at y = 0: a slim grey body on long yellow-brown
 * legs, a long white S-necked neck with a black-streaked front, a white face with a black stripe running back into a
 * thin crest, and a long dagger bill of dull yellow. Grey wings with black flight feathers.
 */
function heronGeometry(): Record<string, THREE.BufferGeometry> {
  const grey = lin(0x80868c), pale = lin(0xb9bcbd), white = lin(0xe6e5df), black = lin(0x18191b), bill = lin(0xb99a3e), leg = lin(0x8a7744);
  const body = sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0.64, -0.03], r: [0.085, 0.095, 0.2] },
      // Folded wings over the back and sides, their black tips crossing over the short tail.
      { kind: 'ell', bone: 0, c: [0.06, 0.67, -0.06], r: [0.035, 0.08, 0.21], rot: [0.12, 0, 0], k: 0.025 },
      { kind: 'ell', bone: 0, c: [-0.06, 0.67, -0.06], r: [0.035, 0.08, 0.21], rot: [0.12, 0, 0], k: 0.025 },
      { kind: 'ell', bone: 0, c: [0, 0.6, -0.25], r: [0.045, 0.02, 0.07], k: 0.03 },
      // The neck in an S: up from the breast, back, then forward to the head.
      { kind: 'cone', bone: 0, a: [0, 0.68, 0.13], b: [0, 0.82, 0.16], ra: 0.042, rb: 0.026, k: 0.03 },
      { kind: 'cone', bone: 0, a: [0, 0.82, 0.16], b: [0, 0.93, 0.12], ra: 0.026, rb: 0.022, k: 0.02 },
      { kind: 'cone', bone: 0, a: [0, 0.93, 0.12], b: [0, 0.99, 0.18], ra: 0.022, rb: 0.024, k: 0.015 },
      { kind: 'ell', bone: 0, c: [0, 1.0, 0.205], r: [0.026, 0.03, 0.05] },
      { kind: 'cone', bone: 0, a: [0, 0.996, 0.245], b: [0, 0.988, 0.37], ra: 0.013, rb: 0.002, k: 0.008 },
      // The crest: a thin black plume trailing back from the crown.
      { kind: 'cone', bone: 0, a: [0, 1.02, 0.19], b: [0, 1.005, 0.08], ra: 0.006, rb: 0.002, k: 0.006 },
    ],
    {
      cell: 0.01,
      k: 0.04,
      bones: 0,
      paint: (x, y, z) => {
        if (z > 0.235 && y > 0.97) return bill;
        if (y > 0.985 && z < 0.21 && Math.abs(x) < 0.012) return black;
        if (y > 0.965 && z > 0.17 && Math.abs(Math.abs(x) - 0.02) < 0.008 && y < 1.015) return black;
        if (y > 0.7 && z > 0.08) return Math.abs(x) < 0.01 && z > 0.14 && y < 0.95 ? black : white;
        if (z < -0.2) return black;
        if (y < 0.6) return pale;
        return furR(x, y, z, grey);
      },
    },
  );
  const legs = paint(merge([
    limb([0.03, 0.58, -0.02], [0.03, 0.31, 0.0], 0.012, 0.009, 5), limb([0.03, 0.31, 0.0], [0.03, 0.0, 0.02], 0.008, 0.006, 5),
    limb([-0.03, 0.58, -0.02], [-0.03, 0.31, 0.0], 0.012, 0.009, 5), limb([-0.03, 0.31, 0.0], [-0.03, 0.0, 0.02], 0.008, 0.006, 5),
    limb([0.03, 0.005, 0.02], [0.03, 0.005, 0.11], 0.004, 0.003, 4), limb([-0.03, 0.005, 0.02], [-0.03, 0.005, 0.11], 0.004, 0.003, 4),
  ]), () => leg);
  // Broad, rounded wings, the outer half's flight feathers black.
  const out: [number, number][] = [[0, 0.1], [0.2, 0.13], [0.42, 0.12], [0.62, 0.09], [0.78, 0.04], [0.86, -0.04], [0.82, -0.12], [0.7, -0.17], [0.5, -0.2], [0.3, -0.19], [0.12, -0.16], [0, -0.12]];
  const col = (x: number, z: number): THREE.Color => (x > 0.5 || z < -0.15 ? lin(0x26282b) : x > 0.3 ? lin(0x6c7176) : lin(0x8b9196));
  return { body, legs, wingL: wingShape(out, -1, col), wingR: wingShape(out, 1, col) };
}

/** A heron flies with slow, deep beats, its legs trailing behind; standing, it is still, the neck now and then craned. */
const poseHeron: Pose = (a, frame, out, time) => {
  const flying = a.alt > 0.15 || a.state === FLY || a.state === PASS || (a.state === LAND && a.alt > 0.05);
  const peck = a.state === GRAZE && !flying ? a.head * 0.12 : 0;
  out[0].copy(frame).multiply(T.makeTranslation(0, 0.6, 0)).multiply(Rm.makeRotationAxis(X, peck)).multiply(T.makeTranslation(0, -0.6, 0));
  const flap = flying ? 0.7 * Math.sin(time * 7.5 + a.id) + 0.1 : 0;
  joint(out[1], out[0], -0.07, 0.7, 0.02, 0, -flap);
  joint(out[2], out[0], 0.07, 0.7, 0.02, 0, flap);
  if (!flying) {
    out[1].multiply(Rm.makeScale(0, 0, 0));
    out[2].multiply(Rm.makeScale(0, 0, 0));
  }
  // Legs: straight down standing; swung back level behind the body in flight.
  out[3].copy(out[0]);
  if (flying) out[3].multiply(T.makeTranslation(0, 0.58, -0.02)).multiply(Rm.makeRotationAxis(X, -1.45)).multiply(T.makeTranslation(0, -0.58, 0.02));
};

// ---------------------------------------------------------------------------------------------- step 94: Emberleaf

/**
 * The red squirrel (about 22 cm, its tail as long again), facing +z, feet at y = 0: a slim, arched, russet body with a
 * cream belly, big haunches, tufted ears, and a great brush of a tail that rises behind it and curls back at the top.
 */
function squirrelGeometry(): Record<string, THREE.BufferGeometry> {
  const red = lin(0x9a4a20), backC = lin(0x7a3717), cream = lin(0xcdbb9c), tail = lin(0x9a4c22), tailTip = lin(0xc98a55), dark = lin(0x120d0a), paw = lin(0x6b3216), tuft = lin(0x4a2210);
  const body = sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0.075, -0.03], r: [0.042, 0.055, 0.062] },
      { kind: 'ell', bone: 0, c: [0, 0.1, 0.03], r: [0.033, 0.045, 0.05] },
      // Haunches and long hind feet; forepaws reaching down.
      { kind: 'ell', bone: 0, c: [0.036, 0.045, -0.035], r: [0.02, 0.038, 0.042] },
      { kind: 'ell', bone: 0, c: [-0.036, 0.045, -0.035], r: [0.02, 0.038, 0.042] },
      { kind: 'cone', bone: 0, a: [0.036, 0.009, -0.06], b: [0.038, 0.007, 0.015], ra: 0.01, rb: 0.007, k: 0.012 },
      { kind: 'cone', bone: 0, a: [-0.036, 0.009, -0.06], b: [-0.038, 0.007, 0.015], ra: 0.01, rb: 0.007, k: 0.012 },
      { kind: 'cone', bone: 0, a: [0.022, 0.085, 0.05], b: [0.022, 0.007, 0.075], ra: 0.011, rb: 0.006, k: 0.012 },
      { kind: 'cone', bone: 0, a: [-0.022, 0.085, 0.05], b: [-0.022, 0.007, 0.075], ra: 0.011, rb: 0.006, k: 0.012 },
      // The tail: out from the rump, up behind the back, curling away at the top.
      { kind: 'cone', bone: 0, a: [0, 0.055, -0.08], b: [0, 0.075, -0.125], ra: 0.014, rb: 0.026, k: 0.016 },
      { kind: 'cone', bone: 0, a: [0, 0.075, -0.125], b: [0, 0.16, -0.115], ra: 0.028, rb: 0.036, k: 0.02 },
      { kind: 'cone', bone: 0, a: [0, 0.16, -0.115], b: [0, 0.225, -0.115], ra: 0.036, rb: 0.034, k: 0.02 },
      { kind: 'cone', bone: 0, a: [0, 0.225, -0.115], b: [0, 0.25, -0.165], ra: 0.032, rb: 0.016, k: 0.02 },
    ],
    {
      cell: 0.0035,
      k: 0.018,
      bones: 0,
      paint: (x, y, z) => {
        if (z < -0.088) {
          // The brush: streaked along its hairs, paler at its edges and tip.
          const edge = Math.min(1, Math.abs(x) / 0.034);
          const n = Math.sin(x * 420 + y * 60) * Math.sin(y * 330 + z * 150);
          return tail.clone().lerp(tailTip, Math.min(1, edge * edge * 0.7 + Math.max(0, y - 0.22) * 8)).multiplyScalar(1 + 0.28 * n);
        }
        if (y < 0.02) return paw;
        // (Cream chest and belly: the front and underside of the trunk.)
        if (Math.abs(x) < 0.022 && (z > 0.05 && y < 0.115 || y < 0.045)) return cream;
        return fur(x * 6, y * 6, z * 6, y > 0.11 ? backC : red);
      },
    },
  );
  const head = sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0.012, 0.02], r: [0.026, 0.026, 0.032] },
      { kind: 'ell', bone: 0, c: [0, 0.003, 0.048], r: [0.014, 0.014, 0.018] },
      // Upright ears, each ending in a long tuft.
      { kind: 'ell', bone: 0, c: [0.017, 0.042, 0.006], r: [0.009, 0.017, 0.005], rot: [-0.1, 0, -0.25], k: 0.006 },
      { kind: 'ell', bone: 0, c: [-0.017, 0.042, 0.006], r: [0.009, 0.017, 0.005], rot: [-0.1, 0, 0.25], k: 0.006 },
      { kind: 'cone', bone: 0, a: [0.02, 0.054, 0.004], b: [0.026, 0.082, -0.002], ra: 0.005, rb: 0.0015, k: 0.004 },
      { kind: 'cone', bone: 0, a: [-0.02, 0.054, 0.004], b: [-0.026, 0.082, -0.002], ra: 0.005, rb: 0.0015, k: 0.004 },
    ],
    {
      cell: 0.0022,
      k: 0.014,
      bones: 0,
      paint: (x, y, z) => {
        if (Math.hypot(Math.abs(x) - 0.021, y - 0.019, z - 0.034) < 0.0068) return dark;
        if (z > 0.063 && y > -0.001) return dark;
        if (y > 0.056) return tuft;
        if (y < 0.0) return cream;
        return furR(x, y, z, red);
      },
    },
  );
  return { body, head };
}
/** Drawn a little over life size, so they can be picked out among the leaves. */
const SQUIRREL_SCALE = 1.2;

/** A squirrel bounds in low arcs with its tail streaming; it sits up to nibble, and freezes upright when alarmed. */
const poseSquirrel: Pose = (a, frame, out, time) => {
  const moving = Math.min(1, a.speed / 0.8);
  const ph = a.gait % 1;
  const lift = moving * Math.sin(Math.PI * ph) * (a.speed > 2 ? 0.13 : 0.05);
  const sit = a.state === ALERT ? 0.6 : a.state === GRAZE && Math.sin(time * 0.35 + a.id * 2.1) > 0.1 ? 0.45 : 0;
  const pitch = moving * 0.35 * Math.cos(Math.PI * ph) - sit;
  out[0].copy(frame).multiply(T.makeTranslation(0, lift, -0.05)).multiply(Rm.makeRotationAxis(X, pitch)).multiply(T.makeTranslation(0, 0, 0.05));
  const nibble = a.state === GRAZE ? 0.2 + 0.1 * Math.sin(time * 13 + a.id) : 0;
  joint(out[1], out[0], 0, 0.128, 0.062, sit * 0.75 + nibble - moving * 0.2);
};

/**
 * The grey goose (about 0.75 m tall, wings 1.6 m across), feet at y = 0: a heavy grey-brown body barred with pale
 * feather edges, a white rump and belly behind, a thick neck and wedge head with an orange-pink bill, pink legs.
 */
function gooseGeometry(): Record<string, THREE.BufferGeometry> {
  const brown = lin(0x6e6255), bar = lin(0x81766a), breast = lin(0x968b7d), white = lin(0xe9e6de), darkB = lin(0x3a332c), bill = lin(0xc97a4a), leg = lin(0xb8776a), neckC = lin(0x655a4d), eye = lin(0x0e0c0a);
  const body = sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0.34, -0.02], r: [0.115, 0.115, 0.23] },
      { kind: 'ell', bone: 0, c: [0, 0.35, 0.12], r: [0.095, 0.1, 0.11] },
      // Folded wings, their tips over the tail.
      { kind: 'ell', bone: 0, c: [0.085, 0.375, -0.07], r: [0.04, 0.085, 0.22], rot: [0.08, 0, 0], k: 0.03 },
      { kind: 'ell', bone: 0, c: [-0.085, 0.375, -0.07], r: [0.04, 0.085, 0.22], rot: [0.08, 0, 0], k: 0.03 },
      { kind: 'ell', bone: 0, c: [0, 0.355, -0.29], r: [0.06, 0.02, 0.09], k: 0.04 },
    ],
    {
      cell: 0.01,
      k: 0.05,
      bones: 0,
      paint: (x, y, z) => {
        if (z < -0.31) return y > 0.36 ? darkB : white;
        if (y < 0.3 && z < 0.0) return white;
        if (y < 0.33 && z > 0.02) return furR(x, y, z, breast);
        if (Math.abs(x) < 0.05 && z < -0.2 && y < 0.42) return white;
        // Rows of pale-edged feathers over the back and the folded wings.
        const row = Math.sin(z * 95 + Math.sin(x * 60) * 0.8);
        return furR(x, y, z, row > 0.72 ? bar : brown);
      },
    },
  );
  // Neck and head, from the breast (its own part: up on the ground, stretched forward in flight). Along +y, face +z.
  const neck = sdfGeometry(
    [
      { kind: 'cone', bone: 0, a: [0, -0.04, -0.01], b: [0, 0.12, 0.0], ra: 0.062, rb: 0.036, k: 0.03 },
      { kind: 'cone', bone: 0, a: [0, 0.12, 0.0], b: [0, 0.28, 0.0], ra: 0.036, rb: 0.031, k: 0.02 },
      { kind: 'ell', bone: 0, c: [0, 0.31, 0.025], r: [0.032, 0.036, 0.05] },
      { kind: 'cone', bone: 0, a: [0, 0.303, 0.055], b: [0, 0.29, 0.125], ra: 0.024, rb: 0.011, k: 0.01 },
    ],
    {
      cell: 0.006,
      k: 0.025,
      bones: 0,
      paint: (x, y, z) => {
        if (z > 0.068) return bill;
        if (Math.hypot(Math.abs(x) - 0.029, y - 0.318, z - 0.04) < 0.008) return eye;
        const groove = Math.sin(Math.atan2(x, z) * 9 + y * 14) > 0.75 && y > 0.05 && y < 0.27;
        return furR(x, y, z, groove ? darkB : y < 0.06 ? breast : neckC);
      },
    },
  );
  const legs = paint(merge([
    limb([0.045, 0.27, -0.02], [0.05, 0.02, 0.0], 0.013, 0.009, 6), limb([-0.045, 0.27, -0.02], [-0.05, 0.02, 0.0], 0.013, 0.009, 6),
    blob(0.028, 0.007, 0.045, [0.05, 0.008, 0.035], 7), blob(0.028, 0.007, 0.045, [-0.05, 0.008, 0.035], 7),
  ]), () => leg);
  // Long wings, broad at the arm and drawn out to a point: pale fore edge, dark flight feathers.
  const out: [number, number][] = [[0, 0.11], [0.18, 0.15], [0.36, 0.14], [0.54, 0.08], [0.7, 0.0], [0.8, -0.08], [0.72, -0.1], [0.62, -0.13], [0.5, -0.17], [0.34, -0.19], [0.16, -0.18], [0, -0.14]];
  const col = (x: number, z: number): THREE.Color => (z < -0.09 || x > 0.6 ? lin(0x2f2a26) : z > 0.07 ? lin(0xa9a49b) : lin(0x766b5e));
  return { body, neck, legs, wingL: wingShape(out, -1, col), wingR: wingShape(out, 1, col) };
}

/** Geese graze with the neck reaching down, stand tall to watch, and fly with steady deep beats, the neck stretched out. */
const poseGoose: Pose = (a, frame, out, time) => {
  const flying = a.alt > 0.15 || a.state === FLY || a.state === PASS || (a.state === LAND && a.alt > 0.05);
  const graze = a.state === GRAZE && !flying && Math.sin(time * 0.5 + a.id * 1.7) > -0.3;
  const flap = flying ? 0.55 * Math.sin(time * 9 + a.id * 1.3) + 0.12 : 0;
  // (The body rides up a little on each downbeat.)
  out[0].copy(frame).multiply(T.makeTranslation(0, flying ? -0.35 - 0.03 * Math.sin(time * 9 + a.id * 1.3 + 1.2) : 0, 0));
  joint(out[1], out[0], 0, 0.4, 0.17, flying ? 1.42 : graze ? 2.05 + 0.12 * a.head : a.state === ALERT ? 0.05 : 0.22);
  // (In flight the face looks ahead: the head's own bend is small, so the whole neck lies level.)
  joint(out[2], out[0], -0.07, 0.41, 0.03, 0, -flap);
  joint(out[3], out[0], 0.07, 0.41, 0.03, 0, flap);
  if (!flying) {
    out[2].multiply(Rm.makeScale(0, 0, 0));
    out[3].multiply(Rm.makeScale(0, 0, 0));
  }
  out[4].copy(out[0]);
  if (flying) out[4].multiply(T.makeTranslation(0, 0.28, -0.05)).multiply(Rm.makeRotationAxis(X, -1.5)).multiply(T.makeTranslation(0, -0.28, 0.05));
};

/** A dragonfly (body 7 cm): big blue-green eyes, a slim metallic blue abdomen; the wings are their own parts. */
function dragonflyGeometry(): Record<string, THREE.BufferGeometry> {
  const blue = lin(0x1d4f8f), thorax = lin(0x2f5a3a), eye = lin(0x2f8f86), dark = lin(0x0c1418);
  const body = paint(
    merge([
      blob(0.0045, 0.0045, 0.0055, [0.0035, 0.001, 0.026], 6), blob(0.0045, 0.0045, 0.0055, [-0.0035, 0.001, 0.026], 6),
      blob(0.0045, 0.005, 0.009, [0, 0, 0.014], 7),
      limb([0, 0, 0.006], [0, -0.001, -0.046], 0.0022, 0.0014, 5),
    ]),
    (_x, _y, z) => (z > 0.021 ? eye : z > 0.005 ? thorax : (Math.round(z * 160) & 1) === 0 ? blue : dark),
  );
  const wing = (side: 1 | -1): THREE.BufferGeometry => {
    const fore: [number, number][] = [[0, 0.004], [0.012, 0.007], [0.03, 0.006], [0.042, 0.002], [0.04, -0.003], [0.02, -0.004], [0, -0.002]];
    const hind: [number, number][] = [[0, 0.003], [0.012, 0.005], [0.03, 0.004], [0.04, 0.0], [0.035, -0.007], [0.015, -0.008], [0, -0.004]];
    const c = (): THREE.Color => lin(0xc9d2d4);
    const f = wingShape(fore, side, c);
    f.translate(0, 0.004, 0.016);
    const h = wingShape(hind, side, c);
    h.translate(0, 0.004, 0.006);
    return mergeGeometries([f, h]);
  };
  return { body, wingL: wing(-1), wingR: wing(1) };
}

/** Dragonfly wings buzz: a fast, shallow blur, held out flat when hovering still. */
const poseDragonfly: Pose = (a, frame, out, time) => {
  out[0].copy(frame);
  const beat = 0.22 * Math.sin(time * 70 + a.id * 1.3);
  joint(out[1], frame, 0, 0, 0, 0, -beat);
  joint(out[2], frame, 0, 0, 0, 0, beat);
};

// ---------------------------------------------------------------------------------------------- step 96: Stonecrown

interface FurLock {
  /** Metres. */
  len: number;
  width: number;
  /** The way it lies (before it is laid along the surface): down for hanging wool, back for short fur. */
  lie: readonly [number, number, number];
  /** Brightness at the tip (the root is a little dark). */
  tip: number;
}

/**
 * Step 96: locks of fur over a coat (the goat's wool, the marmot's fur): thin tapered tufts rooted on points of the
 * body's surface and lying along it. `pick` says which points grow one (null = none). On a skinned body each lock moves
 * with the bones of the point it grows from.
 */
function furLocks(body: THREE.BufferGeometry, pick: (x: number, y: number, z: number, bone: number, roll: number) => FurLock | null): THREE.BufferGeometry {
  const P = body.attributes.position, N = body.attributes.normal, C = body.attributes.color;
  const SI = body.attributes.skinIndex, SW = body.attributes.skinWeight;
  const pos: number[] = [], nor: number[] = [], col: number[] = [], si: number[] = [], sw: number[] = [];
  const at = new THREE.Vector3(), n = new THREE.Vector3(), dir = new THREE.Vector3(), side = new THREE.Vector3(), tip = new THREE.Vector3(), q = new THREE.Vector3();
  const hash = (i: number, k: number): number => { const h = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return h - Math.floor(h); };
  for (let v = 0; v < P.count; v++) {
    const k = pick(P.getX(v), P.getY(v), P.getZ(v), SI ? SI.getX(v) : 0, hash(v, 1));
    if (!k) continue;
    at.fromBufferAttribute(P, v);
    n.fromBufferAttribute(N, v);
    const len = k.len * (0.7 + 0.6 * hash(v, 2));
    // Laid along the surface, lifting just clear of it.
    dir.set(...k.lie);
    dir.addScaledVector(n, -dir.dot(n)).normalize().addScaledVector(n, 0.14 + 0.1 * hash(v, 3)).normalize();
    side.crossVectors(dir, n).normalize().multiplyScalar(k.width * (0.75 + 0.5 * hash(v, 4)));
    at.addScaledVector(n, -len * 0.02);
    tip.copy(at).addScaledVector(dir, len);
    const tone = 0.8 + 0.35 * hash(v, 5);
    const quad = [
      [q.copy(at).sub(side).toArray(), 0.78], [q.copy(at).lerp(tip, 0.45).addScaledVector(n, len * 0.1).toArray(), 0.95], [q.copy(at).add(side).toArray(), 0.78],
      [q.copy(at).sub(side).toArray(), 0.78], [tip.toArray(), k.tip], [q.copy(at).lerp(tip, 0.45).addScaledVector(n, len * 0.1).toArray(), 0.95],
      [q.copy(at).lerp(tip, 0.45).addScaledVector(n, len * 0.1).toArray(), 0.95], [tip.toArray(), k.tip], [q.copy(at).add(side).toArray(), 0.78],
    ] as [number[], number][];
    // Each triangle is wound to face out from the coat (the material draws front faces only).
    for (let t = 0; t < quad.length; t += 3) {
      const [a, b, c] = [quad[t][0], quad[t + 1][0], quad[t + 2][0]];
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
      if ((uy * wz - uz * wy) * n.x + (uz * wx - ux * wz) * n.y + (ux * wy - uy * wx) * n.z < 0) [quad[t + 1], quad[t + 2]] = [quad[t + 2], quad[t + 1]];
    }
    for (const [w, t] of quad) {
      pos.push(...w);
      nor.push(n.x, n.y, n.z);
      col.push(C.getX(v) * t * tone, C.getY(v) * t * tone, C.getZ(v) * t * tone);
      if (SI) {
        si.push(SI.getX(v), SI.getY(v), SI.getZ(v), SI.getW(v));
        sw.push(SW.getX(v), SW.getY(v), SW.getZ(v), SW.getW(v));
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  if (SI) {
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  }
  return g;
}

/**
 * The mountain goat, on the deer's bones (drawn about three quarters of the deer's size): a deep, blocky body with a
 * high shoulder hump, a shaggy cream-white coat hanging in a skirt and baggy leggings, a long face with a beard, black
 * nose and hooves, and two short black horns curving back.
 */
export function goatGeometry(): THREE.BufferGeometry {
  const root = new THREE.Object3D();
  const bones = deerBones();
  root.add(bones[0]);
  root.updateMatrixWorld(true);
  const rest = bones.map((b) => b.matrixWorld.clone());
  const inv = rest.map((m) => m.clone().invert());
  const base = deerPrims().filter((_p, i) => i !== 5 && i !== 10 && i !== 11);
  base.push(
    // Shoulder hump, a deep shaggy barrel, the skirt along the belly, a stub of a tail.
    { kind: 'ell', bone: 0, c: [0, 0.17, 0.26], r: [0.14, 0.18, 0.24] },
    { kind: 'ell', bone: 0, c: [0, 0.1, -0.08], r: [0.16, 0.16, 0.5] },
    { kind: 'ell', bone: 0, c: [0, -0.08, -0.04], r: [0.25, 0.3, 0.5] },
    { kind: 'ell', bone: 0, c: [0, -0.26, 0.04], r: [0.17, 0.2, 0.42] },
    { kind: 'ell', bone: 0, c: [0, -0.08, -0.46], r: [0.2, 0.27, 0.2] },
    { kind: 'ell', bone: 0, c: [0, 0.1, -0.68], r: [0.05, 0.08, 0.05], k: 0.04 },
    // A thick neck and ruff.
    { kind: 'cone', bone: 1, a: [0, -0.08, 0.02], b: [0, 0.44, 0.0], ra: 0.25, rb: 0.15 },
    { kind: 'ell', bone: 1, c: [0, 0.02, 0.13], r: [0.13, 0.26, 0.13], k: 0.05 },
    // A bigger, deeper head than the deer's: broad brow, long blunt muzzle.
    { kind: 'ell', bone: 2, c: [0, 0.045, 0.05], r: [0.088, 0.095, 0.12], k: 0.04 },
    { kind: 'cone', bone: 2, a: [0, 0.02, 0.1], b: [0, -0.025, 0.29], ra: 0.074, rb: 0.052, k: 0.04 },
    // Ears out to the sides, and the beard.
    { kind: 'ell', bone: 2, c: [0.1, 0.09, -0.02], r: [0.06, 0.022, 0.016], rot: [0, 0, -0.25], k: 0.02 },
    { kind: 'ell', bone: 2, c: [-0.1, 0.09, -0.02], r: [0.06, 0.022, 0.016], rot: [0, 0, 0.25], k: 0.02 },
    { kind: 'cone', bone: 2, a: [0, -0.06, 0.2], b: [0, -0.2, 0.17], ra: 0.045, rb: 0.02, k: 0.03 },
  );
  // Baggy leggings down to the knee and hock.
  for (const s of [1, -1]) {
    const fu = s > 0 ? 3 : 5, hu = s > 0 ? 7 : 9;
    base.push(
      { kind: 'cone', bone: fu, a: [0, -0.02, 0], b: [0, -0.42, 0], ra: 0.125, rb: 0.1, k: 0.05 },
      { kind: 'cone', bone: fu + 1, a: [0, 0, 0], b: [0, -0.4, 0.01], ra: 0.07, rb: 0.044, k: 0.03 },
      { kind: 'cone', bone: hu, a: [0, -0.04, 0.02], b: [0, -0.46, 0], ra: 0.15, rb: 0.105, k: 0.05 },
      { kind: 'cone', bone: hu + 1, a: [0, 0.02, -0.02], b: [0, -0.37, 0], ra: 0.07, rb: 0.044, k: 0.03 },
    );
  }
  const prims = base.map((p) => toModel(p, rest[p.bone]));
  const coat = lin(0xcfc6b3), shade = lin(0x8f826b), under = lin(0xb3a68e), dark = lin(0x1a1613), face = lin(0xc2b8a4), eye = lin(0x0d0a08);
  const v = new THREE.Vector3();
  const mixC = (a: THREE.Color, b: THREE.Color, t: number): THREE.Color => a.clone().lerp(b, Math.max(0, Math.min(1, t)));
  const body = sdfGeometry(prims, {
    cell: 0.022,
    k: 0.08,
    bones: DEER_BONES.length,
    blend: 0.028,
    paint: (x, y, z, bone) => {
      v.set(x, y, z).applyMatrix4(inv[bone]);
      // Hanging locks: dark partings running down the coat.
      const lock = Math.sin(z * 46 + Math.sin(y * 13) * 1.6) * Math.sin(x * 38 + y * 5);
      let c: THREE.Color;
      if (bone === 2) {
        if (v.z > 0.325) return dark;
        if (Math.hypot(Math.abs(v.x) - 0.084, v.y - 0.055, v.z - 0.12) < 0.026) return eye;
        c = face;
      } else if (bone >= 3 && bone % 2 === 0) c = v.y < -0.39 ? dark : mixC(under, shade, -v.y * 1.4);
      else c = mixC(coat, under, (1.0 - y) * 2.2);
      return fur(x, y, z, mixC(c, shade, Math.max(0, lock) * 0.3));
    },
  });
  // The horns: short, slim, black, curving back.
  const horn = lin(0x191512);
  const tubes: THREE.BufferGeometry[] = [];
  for (const s of [1, -1]) {
    const pts = [
      [0.038 * s, 0.1, 0.03],
      [0.05 * s, 0.2, 0.015],
      [0.062 * s, 0.29, -0.035],
      [0.07 * s, 0.35, -0.115],
    ];
    for (let i = 0; i + 1 < pts.length; i++) tubes.push(limb(pts[i], pts[i + 1], 0.024 - i * 0.007, 0.017 - i * 0.007, 7));
  }
  const horns = merge(tubes);
  horns.applyMatrix4(rest[2]);
  paint(horns, () => horn);
  const n = horns.attributes.position.count;
  horns.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4).map((_, i) => (i % 4 === 0 ? 2 : 0)), 4));
  horns.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
  // The hanging coat: not on the face or the shins; longest along the belly, chest and thighs, smoother on the back.
  const wool = furLocks(body, (_x, y, _z, bone, roll) => {
    if (bone === 2 || (bone >= 4 && bone % 2 === 0)) return null;
    const low = Math.max(0, Math.min(1, (1.12 - y) / 0.35));
    if (roll > 0.07 + 0.13 * low) return null;
    return { len: (0.07 + 0.09 * low) * (bone >= 3 ? 0.8 : 1), width: 0.023, lie: [0, -1, -0.25], tip: 1.08 };
  });
  const out = mergeGeometries([body.toNonIndexed(), horns, wool]);
  out.computeBoundingSphere();
  return out;
}

/**
 * The golden eagle: dark brown, its nape and crown washed with gold, a hooked beak with a yellow base, a long fan of a
 * tail with a pale band, and long wings held flat with six open fingers at the tips.
 */
export function eagleGeometry(): Record<string, THREE.BufferGeometry> {
  const brown = lin(0x3f2a1b), darkB = lin(0x21160f), gold = lin(0xa8763a), beak = lin(0x1f1c1a), cere = lin(0xd9a92e), band = lin(0x8d7a62), eye = lin(0x0c0907);
  const body = sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0, 0], r: [0.1, 0.095, 0.27] },
      { kind: 'ell', bone: 0, c: [0, 0.02, 0.22], r: [0.07, 0.065, 0.1] },
      { kind: 'ell', bone: 0, c: [0, 0.035, 0.32], r: [0.045, 0.045, 0.06] },
      { kind: 'cone', bone: 0, a: [0, 0.032, 0.37], b: [0, 0.022, 0.405], ra: 0.02, rb: 0.012, k: 0.01 },
      { kind: 'cone', bone: 0, a: [0, 0.022, 0.405], b: [0, 0.0, 0.412], ra: 0.011, rb: 0.004, k: 0.006 },
      // The tail: a flat fan.
      { kind: 'ell', bone: 0, c: [0, -0.005, -0.34], r: [0.075, 0.013, 0.16], k: 0.04 },
      { kind: 'ell', bone: 0, c: [0, -0.005, -0.42], r: [0.115, 0.01, 0.11], k: 0.03 },
    ],
    {
      cell: 0.0095,
      k: 0.045,
      bones: 0,
      paint: (x, y, z) => {
        if (z > 0.385) return beak;
        if (z > 0.367) return cere;
        if (Math.hypot(Math.abs(x) - 0.038, y - 0.05, z - 0.345) < 0.011) return eye;
        if (z > 0.17 && y > 0.005) return fur(x * 3, y * 3, z * 3, brown.clone().lerp(gold, Math.min(1, (z - 0.17) * 9)));
        if (z < -0.47) return darkB;
        if (z < -0.33) return fur(x, y, z, band);
        return fur(x * 2, y * 2, z * 2, brown);
      },
    },
  );
  const out: [number, number][] = [
    [0, 0.13], [0.25, 0.18], [0.5, 0.19], [0.74, 0.15],
    [0.94, 0.12], [1.02, 0.07], [1.08, 0.03], [1.01, 0.01], [1.08, -0.04], [0.99, -0.05], [1.03, -0.11], [0.93, -0.1], [0.94, -0.17], [0.85, -0.14], [0.82, -0.2], [0.72, -0.17],
    [0.5, -0.21], [0.25, -0.2], [0, -0.13],
  ];
  // Pale-washed coverts over dark flight feathers.
  const col = (x: number, z: number): THREE.Color => (x > 0.78 ? lin(0x120d0a) : z < -0.1 ? lin(0x2a1c13) : z > 0.1 ? lin(0x6b4a2a) : lin(0x4a3320));
  return { body, wingL: wingShape(out, -1, col), wingR: wingShape(out, 1, col) };
}
/** Eagles are drawn a little over life size, so one reads from the game's height. */
const EAGLE_SCALE = 1.25;

/**
 * The marmot (about 50 cm), facing +z, feet at y = 0: a fat, low, grizzled body wider behind, short dark legs, a bushy
 * dark tail, and a blunt head with small round ears, a dark cap and a pale muzzle.
 */
export function marmotGeometry(): Record<string, THREE.BufferGeometry> {
  const back = lin(0x6b563d), belly = lin(0x8f6a42), dark = lin(0x1d1611), paw = lin(0x33261b), pale = lin(0xa39478), tail = lin(0x3b2b1e);
  const body = sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0.115, -0.07], r: [0.105, 0.1, 0.15] },
      { kind: 'ell', bone: 0, c: [0, 0.12, 0.08], r: [0.08, 0.085, 0.11] },
      { kind: 'ell', bone: 0, c: [0.07, 0.06, -0.09], r: [0.045, 0.06, 0.07] },
      { kind: 'ell', bone: 0, c: [-0.07, 0.06, -0.09], r: [0.045, 0.06, 0.07] },
      { kind: 'cone', bone: 0, a: [0.075, 0.015, -0.13], b: [0.08, 0.012, -0.03], ra: 0.02, rb: 0.015, k: 0.02 },
      { kind: 'cone', bone: 0, a: [-0.075, 0.015, -0.13], b: [-0.08, 0.012, -0.03], ra: 0.02, rb: 0.015, k: 0.02 },
      { kind: 'cone', bone: 0, a: [0.05, 0.09, 0.12], b: [0.055, 0.014, 0.16], ra: 0.03, rb: 0.016, k: 0.02 },
      { kind: 'cone', bone: 0, a: [-0.05, 0.09, 0.12], b: [-0.055, 0.014, 0.16], ra: 0.03, rb: 0.016, k: 0.02 },
      { kind: 'cone', bone: 0, a: [0, 0.09, -0.2], b: [0, 0.05, -0.36], ra: 0.035, rb: 0.028, k: 0.03 },
    ],
    {
      cell: 0.0105,
      k: 0.035,
      bones: 0,
      paint: (x, y, z) => {
        if (z < -0.22) return furR(x, y, z, z < -0.32 ? dark : tail);
        if (y < 0.035) return paw;
        if (y < 0.08 || (z > 0.12 && y < 0.13)) return furR(x, y, z, belly);
        return furR(x, y, z, back.clone().lerp(belly, Math.max(0, (0.11 - y) * 20)));
      },
    },
  );
  const head = sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0.015, 0.04], r: [0.055, 0.052, 0.07] },
      { kind: 'ell', bone: 0, c: [0, 0.0, 0.095], r: [0.034, 0.032, 0.035] },
      { kind: 'ell', bone: 0, c: [0.044, 0.058, 0.012], r: [0.015, 0.017, 0.008], k: 0.01 },
      { kind: 'ell', bone: 0, c: [-0.044, 0.058, 0.012], r: [0.015, 0.017, 0.008], k: 0.01 },
    ],
    {
      cell: 0.0064,
      k: 0.025,
      bones: 0,
      paint: (x, y, z) => {
        if (Math.hypot(Math.abs(x) - 0.044, y - 0.03, z - 0.072) < 0.0095) return dark;
        if (z > 0.12 && y > -0.004) return dark;
        if (y > 0.036) return furR(x, y, z, tail);
        return furR(x, y, z, (y < 0.0 ? belly : back).clone().lerp(pale, Math.max(0, Math.min(1, (z - 0.075) * 30))));
      },
    },
  );
  // Thick grizzled fur, lying back: pale tips over brown, a brush of a tail.
  const furB = furLocks(body, (_x, y, z, _b, roll) => (y < 0.04 || roll > 0.62 ? null : z < -0.2 ? { len: 0.05, width: 0.0065, lie: [0, -0.5, -1], tip: 1.3 } : { len: 0.034, width: 0.006, lie: [0, -0.45, -1], tip: 1.75 }));
  const furH = furLocks(head, (x, y, z, _b, roll) => (z > 0.055 || roll > 0.5 || (Math.abs(x) > 0.03 && y > 0.05) ? null : { len: 0.02, width: 0.0035, lie: [0, -0.4, -1], tip: 1.5 }));
  return { body: mergeGeometries([body.index ? body.toNonIndexed() : body, furB]), head: mergeGeometries([head.index ? head.toNonIndexed() : head, furH]) };
}
/** Drawn a little over life size, so a colony can be picked out among the heather. */
const MARMOT_SCALE = 1.25;

/** A marmot waddles close to the ground, gallops low when it bolts, and sits bolt upright to look round. */
const poseMarmot: Pose = (a, frame, out, time) => {
  const moving = Math.min(1, a.speed / 0.5);
  const run = Math.min(1, Math.max(0, (a.speed - 1.5) / 1.5));
  const ph = a.gait * Math.PI * 2;
  const lookout = a.state === GRAZE && Math.sin(time * 0.23 + a.id * 2.7) > 0.45;
  const sit = moving > 0.3 ? 0 : a.state === ALERT ? 1.15 : lookout ? 0.95 : 0;
  const lift = moving * (0.012 + 0.03 * run) * Math.abs(Math.sin(ph));
  out[0].copy(frame).multiply(T.makeTranslation(0, lift + sit * 0.035, -0.12)).multiply(Rm.makeRotationAxis(X, -sit + run * 0.14 * Math.sin(ph))).multiply(Rm.makeRotationAxis(Z, moving * (1 - run) * 0.07 * Math.sin(ph))).multiply(T.makeTranslation(0, 0, 0.12));
  const nibble = a.state === GRAZE && !sit ? 0.3 + 0.08 * Math.sin(time * 9 + a.id) : 0;
  joint(out[1], out[0], 0, 0.155, 0.155, sit * 0.95 + nibble, 0, sit ? 0.5 * Math.sin(time * 0.7 + a.id) : 0);
};

// ---------------------------------------------------------------------------------------------- step 98: Saltshore

/**
 * The shore crab, facing +z (it runs sideways, along its x): a broad coral-red shell with a paler rim, eyes on stalks,
 * a big claw and a small one held up in front, and eight arched legs in two sets that step in turn.
 */
export function crabGeometry(): Record<string, THREE.BufferGeometry> {
  const shell = lin(0xb5431f), rim = lin(0xd98a52), under = lin(0xe3bd90), claw = lin(0xcf5a2a), tip = lin(0xf0d9b8), eye = lin(0x0c0a09), leg = lin(0xc06a3c);
  const arm = (s: 1 | -1, big: number): Prim[] => [
    { kind: 'cone', bone: 1, a: [0.055 * s, 0.045, 0.035], b: [0.092 * s, 0.05, 0.075], ra: 0.011, rb: 0.012, k: 0.008 },
    { kind: 'ell', bone: 1, c: [0.082 * s, 0.056, 0.104], r: [0.018 * big, 0.016 * big, 0.027 * big], rot: [0, -0.5 * s, 0], k: 0.008 },
    { kind: 'cone', bone: 1, a: [(0.082 - 0.008 * big) * s, 0.062, 0.12], b: [0.056 * s, 0.066, 0.12 + 0.03 * big], ra: 0.0085 * big, rb: 0.0025, k: 0.004 },
    { kind: 'cone', bone: 1, a: [(0.08 - 0.014 * big) * s, 0.048, 0.116], b: [0.052 * s, 0.05, 0.115 + 0.024 * big], ra: 0.006 * big, rb: 0.0022, k: 0.003 },
  ];
  const body = sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0.052, 0], r: [0.075, 0.027, 0.05] },
      { kind: 'ell', bone: 0, c: [0, 0.045, 0.02], r: [0.07, 0.02, 0.04] },
      ...arm(1, 1.35), ...arm(-1, 0.95),
      { kind: 'cone', bone: 2, a: [0.02, 0.062, 0.045], b: [0.023, 0.088, 0.052], ra: 0.0042, rb: 0.0036, k: 0.004 },
      { kind: 'cone', bone: 2, a: [-0.02, 0.062, 0.045], b: [-0.023, 0.088, 0.052], ra: 0.0042, rb: 0.0036, k: 0.004 },
      { kind: 'ell', bone: 3, c: [0.0235, 0.093, 0.053], r: [0.0065, 0.0085, 0.0065], k: 0.002 },
      { kind: 'ell', bone: 3, c: [-0.0235, 0.093, 0.053], r: [0.0065, 0.0085, 0.0065], k: 0.002 },
    ],
    {
      cell: 0.0038,
      k: 0.012,
      bones: 0,
      paint: (x, y, z, bone) => {
        if (bone === 3) return eye;
        if (bone === 2) return rim;
        if (bone === 1) return z > 0.128 ? tip : y < 0.045 ? under : furR(x * 6, y * 6, z * 6, claw);
        if (y < 0.042) return under;
        const e = Math.hypot(x / 0.078, z / 0.056);
        // Pale freckles and two dimples over the back.
        const fleck = Math.sin(x * 260 + z * 90) * Math.sin(z * 310 - x * 70) > 0.62;
        const dimple = Math.hypot(Math.abs(x) - 0.018, z + 0.004) < 0.007;
        return furR(x * 6, y * 6, z * 6, dimple ? shell.clone().multiplyScalar(0.5) : fleck ? rim : shell.clone().lerp(rim, Math.max(0, (e - 0.78) * 4)));
      },
    },
  );
  const legs = (odd: number): THREE.BufferGeometry => {
    const g: THREE.BufferGeometry[] = [];
    for (const s of [1, -1])
      for (let k = 0; k < 4; k++) {
        if ((k + (s > 0 ? 0 : 1)) % 2 !== odd) continue;
        const z = 0.024 - k * 0.019, sp = 0.03 - k * 0.028;
        const a = [0.058 * s, 0.044, z], b = [0.112 * s, 0.083, z + sp * 0.8], c = [0.15 * s, 0.04, z + sp * 1.4], d = [0.168 * s, 0.0, z + sp * 1.7];
        g.push(limb(a, b, 0.0085, 0.0068, 6), limb(b, c, 0.0068, 0.0048, 6), limb(c, d, 0.0048, 0.0012, 5));
      }
    return paint(merge(g), (x) => (Math.abs(x) > 0.152 ? tip : Math.abs(x) > 0.105 && Math.abs(x) < 0.118 ? rim : leg));
  };
  return { body, legsA: legs(0), legsB: legs(1) };
}
/** Drawn about half as large again as life, so crabs read on the sand. */
const CRAB_SCALE = 1.6;

/** A crab's hole in the sand: a dark mouth with a ring of rolled sand pellets on one side. */
export function crabHoleGeometry(): THREE.BufferGeometry {
  const dark = lin(0x120d08), sand = lin(0xb89f74), wet = lin(0x8f7650);
  const mouth = paint(blob(0.062, 0.008, 0.05, [0, 0.002, 0], 14), () => dark);
  const parts = [mouth];
  for (let i = 0; i < 26; i++) {
    const h = (k: number): number => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
    const a = h(1) * 4.2 - 0.6, d = 0.066 + 0.09 * h(2) ** 1.5, r = 0.009 + 0.009 * h(3);
    parts.push(paint(blob(r * 1.1, r * 0.8, r, [Math.cos(a) * d, r * 0.4, Math.sin(a) * d], 6), () => (h(4) > 0.6 ? wet : sand)));
  }
  return merge(parts);
}

/** Crabs: a quick low scuttle with the leg sets stepping in turn; still, the claws lift and dip as they pick at the sand. */
const poseCrab: Pose = (a, frame, out, time) => {
  const moving = Math.min(1, a.speed / 0.4);
  const ph = a.gait * Math.PI * 2;
  // (It runs along its own x: the body is turned side on to the way it goes. Hiding, it sinks into its hole.)
  const gone = a.state === HIDE ? a.head : 0;
  out[0].copy(frame).multiply(Rm.makeRotationAxis(Yv, a.id % 2 ? Math.PI / 2 : -Math.PI / 2)).multiply(T.makeTranslation(0, moving * 0.006 * Math.abs(Math.sin(ph)) - 0.13 * gone, 0)).multiply(Rm.makeRotationAxis(X, a.state === ALERT ? -0.22 : 0.05 * Math.sin(time * 3.1 + a.id)));
  if (gone > 0) out[0].multiply(Rm.makeScale(1 - 0.55 * gone, 1, 1 - 0.55 * gone));
  joint(out[1], out[0], 0, 0.004 * moving * Math.max(0, Math.sin(ph)), 0, 0, moving * 0.09 * Math.sin(ph), moving * 0.2 * Math.cos(ph));
  joint(out[2], out[0], 0, 0.004 * moving * Math.max(0, -Math.sin(ph)), 0, 0, -moving * 0.09 * Math.sin(ph), -moving * 0.2 * Math.cos(ph));
};

/**
 * The gull, facing +z, feet at y = 0: white, with a pearl-grey back and wings, black wing tips with white spots, a
 * yellow bill with a red mark, and pink legs.
 */
export function gullGeometry(): Record<string, THREE.BufferGeometry> {
  const white = lin(0xeeece6), grey = lin(0x9aa3aa), black = lin(0x17181a), bill = lin(0xe0a326), red = lin(0xb5301c), eye = lin(0x0d0c0b), leg = lin(0xc98b7d);
  const body = sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0.2, 0], r: [0.068, 0.07, 0.15] },
      { kind: 'ell', bone: 0, c: [0, 0.215, 0.09], r: [0.055, 0.062, 0.075] },
      { kind: 'cone', bone: 0, a: [0, 0.235, 0.11], b: [0, 0.3, 0.145], ra: 0.043, rb: 0.034 },
      { kind: 'ell', bone: 0, c: [0, 0.315, 0.155], r: [0.036, 0.036, 0.045] },
      { kind: 'cone', bone: 0, a: [0, 0.31, 0.19], b: [0, 0.306, 0.238], ra: 0.012, rb: 0.009, k: 0.006 },
      { kind: 'cone', bone: 0, a: [0, 0.306, 0.238], b: [0, 0.294, 0.248], ra: 0.009, rb: 0.004, k: 0.004 },
      // Folded wings, the dark tips crossing over the tail.
      { kind: 'ell', bone: 1, c: [0.052, 0.22, -0.03], r: [0.024, 0.052, 0.145], rot: [0.12, 0, 0], k: 0.02 },
      { kind: 'ell', bone: 1, c: [-0.052, 0.22, -0.03], r: [0.024, 0.052, 0.145], rot: [0.12, 0, 0], k: 0.02 },
      { kind: 'cone', bone: 1, a: [0.045, 0.232, -0.13], b: [0.012, 0.232, -0.265], ra: 0.02, rb: 0.007, k: 0.015 },
      { kind: 'cone', bone: 1, a: [-0.045, 0.232, -0.13], b: [-0.012, 0.236, -0.265], ra: 0.02, rb: 0.007, k: 0.015 },
      { kind: 'ell', bone: 0, c: [0, 0.205, -0.17], r: [0.045, 0.012, 0.07], k: 0.02 },
    ],
    {
      cell: 0.0072,
      k: 0.03,
      bones: 0,
      paint: (x, y, z, bone) => {
        if (z > 0.194) return z > 0.222 && z < 0.24 && y < 0.303 ? red : bill;
        if (Math.hypot(Math.abs(x) - 0.031, y - 0.325, z - 0.168) < 0.0085) return eye;
        if (bone === 1) return z < -0.17 ? (Math.sin(z * 150) > 0.75 ? white : black) : furR(x * 2, y * 2, z * 2, grey);
        if (y > 0.245 && z < 0.055 && z > -0.14) return furR(x * 2, y * 2, z * 2, grey);
        return furR(x * 2, y * 2, z * 2, white);
      },
    },
  );
  const legs = paint(merge([
    limb([0.026, 0.15, 0.0], [0.03, 0.008, 0.008], 0.0065, 0.005, 6), limb([-0.026, 0.15, 0.0], [-0.03, 0.008, 0.008], 0.0065, 0.005, 6),
    blob(0.018, 0.004, 0.028, [0.03, 0.005, 0.026], 7), blob(0.018, 0.004, 0.028, [-0.03, 0.005, 0.026], 7),
  ]), () => leg);
  // Long narrow wings, bent at the wrist and drawn out to a point.
  const out: [number, number][] = [[0, 0.065], [0.12, 0.085], [0.26, 0.105], [0.4, 0.075], [0.55, 0.01], [0.7, -0.075], [0.66, -0.085], [0.54, -0.075], [0.42, -0.06], [0.28, -0.075], [0.14, -0.09], [0, -0.08]];
  const col = (x: number, z: number): THREE.Color => (x > 0.68 ? white : x > 0.5 ? black : z < -0.055 && x < 0.4 ? white : grey);
  return { body, legs, wingL: wingShape(out, -1, col), wingR: wingShape(out, 1, col) };
}
const GULL_SCALE = 1.35;

/** Gulls ride the wind on stiff bent wings with a few easy beats between, legs tucked; on the sand they walk and peck. */
const poseGull: Pose = (a, frame, out, time) => {
  const flying = a.alt > 0.15 || a.state === FLY || a.state === PASS || (a.state === LAND && a.alt > 0.05);
  const beat = Math.max(0, Math.min(1, 0.5 + 1.4 * Math.sin(time * 0.55 + a.id * 1.9)));
  const flap = flying ? 0.14 + (a.state === LAND ? 0.4 : 0.4 * beat) * Math.sin(time * 8.5 + a.id * 1.3) : 0;
  const peck = !flying && a.state === GRAZE ? Math.max(0, a.head - 0.55) * 1.6 : 0;
  out[0].copy(frame).multiply(T.makeTranslation(0, flying ? -0.2 : 0.15, 0)).multiply(Rm.makeRotationAxis(X, peck)).multiply(T.makeTranslation(0, flying ? 0 : -0.15, 0));
  joint(out[1], out[0], -0.045, 0.235, 0.035, 0, -flap);
  joint(out[2], out[0], 0.045, 0.235, 0.035, 0, flap);
  out[3].copy(flying ? out[0] : frame);
  if (flying) out[3].multiply(Rm.makeScale(0, 0, 0));
  else {
    out[1].multiply(Rm.makeScale(0, 0, 0));
    out[2].multiply(Rm.makeScale(0, 0, 0));
  }
};

/**
 * The sea turtle, facing +z, belly at y = 0 (about 1.1 m): a low heart-shaped shell of amber and brown plates with
 * pale seams, a blunt beaked head and scaled skin; the long front flippers are their own parts.
 */
export function turtleGeometry(): Record<string, THREE.BufferGeometry> {
  const plate = lin(0x5b3f22), amber = lin(0xa9793a), seam = lin(0xcbb27a), skin = lin(0x3d4636), scale = lin(0x9c9668), belly = lin(0xd9c890), eye = lin(0x0b0a09);
  // The shell's plates: a row down the middle and one each side, small ones round the rim.
  const plates: [number, number][] = [[0, 0.33], [0, 0.17], [0, -0.01], [0, -0.19], [0, -0.35]];
  for (const s of [1, -1]) plates.push([0.2 * s, 0.24], [0.225 * s, 0.07], [0.21 * s, -0.11], [0.15 * s, -0.28]);
  const seamOf = (x: number, z: number): { edge: number; r: number; a: number } => {
    let d1 = 9, d2 = 9, c = plates[0];
    for (const p of plates) {
      const d = Math.hypot((x - p[0]) * 0.95, z - p[1]);
      if (d < d1) { d2 = d1; d1 = d; c = p; } else if (d < d2) d2 = d;
    }
    return { edge: d2 - d1, r: d1, a: Math.atan2(x - c[0], z - c[1]) };
  };
  const skinPaint = (x: number, y: number, z: number): THREE.Color => {
    // Scales: dark cells with pale joins.
    const u = Math.sin(x * 105 + Math.sin(z * 40)) * Math.sin(z * 95 + Math.sin(x * 50) * 1.2);
    return furR(x, y, z, Math.abs(u) < 0.16 ? scale : skin);
  };
  const body = sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0.12, 0.05], r: [0.36, 0.17, 0.43], k: 0.02 },
      { kind: 'ell', bone: 0, c: [0, 0.11, -0.24], r: [0.23, 0.125, 0.3], k: 0.1 },
      { kind: 'ell', bone: 0, c: [0, 0.09, 0.02], r: [0.385, 0.045, 0.46], k: 0.03 },
      // Neck, head, beak.
      { kind: 'cone', bone: 1, a: [0, 0.1, 0.4], b: [0, 0.135, 0.56], ra: 0.085, rb: 0.07, k: 0.03 },
      { kind: 'ell', bone: 1, c: [0, 0.15, 0.62], r: [0.076, 0.07, 0.095], k: 0.03 },
      { kind: 'cone', bone: 1, a: [0, 0.142, 0.68], b: [0, 0.125, 0.725], ra: 0.042, rb: 0.016, k: 0.02 },
      // Hind flippers and a stub of a tail.
      { kind: 'ell', bone: 1, c: [0.22, 0.045, -0.44], r: [0.07, 0.022, 0.15], rot: [0, -0.55, 0], k: 0.03 },
      { kind: 'ell', bone: 1, c: [-0.22, 0.045, -0.44], r: [0.07, 0.022, 0.15], rot: [0, 0.55, 0], k: 0.03 },
      { kind: 'cone', bone: 1, a: [0, 0.07, -0.5], b: [0, 0.03, -0.6], ra: 0.03, rb: 0.01, k: 0.02 },
      { kind: 'ell', bone: 2, c: [0, 0.055, 0.0], r: [0.31, 0.055, 0.42], k: 0.03 },
    ],
    {
      cell: 0.0155,
      k: 0.03,
      bones: 0,
      paint: (x, y, z, bone) => {
        if (bone === 1) {
          if (Math.hypot(Math.abs(x) - 0.068, y - 0.168, z - 0.648) < 0.0185) return eye;
          if (z > 0.7) return scale;
          return y < 0.08 && z > 0.3 ? belly : skinPaint(x, y, z);
        }
        if (bone === 2 || y < 0.055) return belly;
        const rim = Math.hypot(x / 0.385, (z - 0.0) / 0.5);
        if (y < 0.125 && rim > 0.86) return Math.abs(Math.sin(Math.atan2(x, z) * 11)) < 0.16 ? seam : furR(x, y, z, plate.clone().lerp(amber, 0.35));
        const s = seamOf(x, z);
        if (s.edge < 0.017) return seam;
        // Streaks fanning out from the back of each plate.
        const fan = 0.5 + 0.5 * Math.sin(s.a * 9 + Math.sin(s.r * 60));
        return furR(x, y, z, plate.clone().lerp(amber, 0.15 + 0.75 * fan * Math.min(1, s.r * 9)));
      },
    },
  );
  const flipper = (s: 1 | -1): THREE.BufferGeometry =>
    sdfGeometry(
      [
        { kind: 'cone', bone: 0, a: [0, 0, 0], b: [0.17 * s, -0.01, 0.045], ra: 0.052, rb: 0.045, k: 0.04 },
        { kind: 'ell', bone: 0, c: [0.27 * s, -0.018, 0.0], r: [0.19, 0.02, 0.075], rot: [0, 0.42 * s, 0], k: 0.04 },
        { kind: 'ell', bone: 0, c: [0.4 * s, -0.022, -0.085], r: [0.13, 0.013, 0.045], rot: [0, 0.75 * s, 0], k: 0.04 },
      ],
      { cell: 0.0115, k: 0.04, bones: 0, paint: (x, y, z) => (y < -0.028 ? belly : skinPaint(x, y, z)) },
    );
  return { body, flipL: flipper(-1), flipR: flipper(1) };
}
const TURTLE_SCALE = 1.2;

/** Turtles heave: both front flippers reach forward together, dig in and drag the body on; the shell rocks with it. */
const poseTurtle: Pose = (a, frame, out, time) => {
  const ph = (a.gait % 1) * Math.PI * 2;
  const on = a.state === GRAZE ? 0 : 1;
  const heave = on * Math.max(0, Math.sin(ph));
  const breath = a.state === GRAZE ? 0.012 * Math.sin(time * 1.1 + a.id) : 0;
  out[0].copy(frame).multiply(T.makeTranslation(0, -0.02 + 0.05 * heave, 0)).multiply(Rm.makeRotationAxis(X, -0.07 * heave + breath));
  // (Reach: swept forward and lifted as it recovers; pull: swept back, pressed down.)
  const sweep = on * 0.62 * Math.cos(ph) + (on ? 0 : -0.35);
  const raise = on * 0.3 * Math.max(0, -Math.sin(ph)) - 0.1;
  joint(out[1], out[0], -0.27, 0.085, 0.27, 0, -raise, sweep);
  joint(out[2], out[0], 0.27, 0.085, 0.27, 0, raise, -sweep);
};

/** The dolphin, nose along +z, about 2.4 m: steel-grey back, pale flank and belly, a curved fin; the tail beats as its own part. */
export function dolphinGeometry(): Record<string, THREE.BufferGeometry> {
  const back = lin(0x232d37), flank = lin(0x4d5a66), belly = lin(0xaab2b3), dark = lin(0x161c22), eye = lin(0x08090a);
  const tone = (_x: number, y: number, z: number): THREE.Color => {
    // The dark cape dips below the fin; a pale flank under it, then the belly.
    const cape = 0.045 + 0.07 * Math.sin(z * 2.6 + 0.5) - 0.02 * Math.sin(z * 7);
    const t = (y - cape) * 14, u = (y + 0.055) * 13;
    return u < 0 ? belly.clone().lerp(flank, Math.max(0, 1 + u)) : t > 1 ? back : flank.clone().lerp(back, Math.max(0, t));
  };
  const body = sdfGeometry(
    [
      { kind: 'ell', bone: 0, c: [0, 0, 0.12], r: [0.215, 0.235, 0.62] },
      { kind: 'cone', bone: 0, a: [0, 0, 0.1], b: [0, 0.03, -0.62], ra: 0.215, rb: 0.085, k: 0.08 },
      // The brow and the beak.
      { kind: 'ell', bone: 0, c: [0, 0.035, 0.68], r: [0.135, 0.13, 0.17], k: 0.07 },
      { kind: 'cone', bone: 0, a: [0, -0.03, 0.8], b: [0, -0.045, 0.98], ra: 0.066, rb: 0.04, k: 0.05 },
      // The back fin, swept back to a hooked tip.
      { kind: 'ell', bone: 1, c: [0, 0.26, 0.0], r: [0.032, 0.14, 0.15], rot: [-0.5, 0, 0], k: 0.05 },
      { kind: 'ell', bone: 1, c: [0, 0.36, -0.1], r: [0.022, 0.11, 0.06], rot: [-0.85, 0, 0], k: 0.035 },
      // Side fins.
      { kind: 'ell', bone: 1, c: [0.23, -0.15, 0.33], r: [0.18, 0.026, 0.075], rot: [0.1, 0.6, -0.55], k: 0.03 },
      { kind: 'ell', bone: 1, c: [-0.23, -0.15, 0.33], r: [0.18, 0.026, 0.075], rot: [0.1, -0.6, 0.55], k: 0.03 },
    ],
    {
      cell: 0.016,
      k: 0.05,
      bones: 0,
      paint: (x, y, z, bone) => {
        if (bone === 1) return y > 0.2 ? back : dark;
        if (Math.hypot(Math.abs(x) - 0.125, y - 0.0, z - 0.7) < 0.021) return eye;
        // The line of the mouth.
        if (z > 0.72 && Math.abs(y + 0.045 - (0.9 - z) * 0.05) < 0.0085) return dark;
        if (z > 0.84) return y > -0.04 ? back : belly;
        return tone(x, y, z);
      },
    },
  );
  const tail = sdfGeometry(
    [
      { kind: 'cone', bone: 0, a: [0, 0, 0.09], b: [0, 0.01, -0.42], ra: 0.078, rb: 0.042, k: 0.03 },
      { kind: 'ell', bone: 0, c: [0.13, 0.01, -0.5], r: [0.19, 0.022, 0.075], rot: [0, -0.5, 0], k: 0.03 },
      { kind: 'ell', bone: 0, c: [-0.13, 0.01, -0.5], r: [0.19, 0.022, 0.075], rot: [0, 0.5, 0], k: 0.03 },
    ],
    { cell: 0.0125, k: 0.03, bones: 0, paint: (x, y, z) => (z < -0.36 ? back : tone(x, y + 0.03, z - 0.6)) },
  );
  return { body, tail };
}

/** The water a dolphin throws up: a ring of flung drops and foam round where it breaks the surface. */
export function splashGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const foam = lin(0xf2f8f8);
  for (let i = 0; i < 240; i++) {
    const h = (k: number): number => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
    const a = h(1) * 6.283, up = h(2), d = 0.18 + 0.42 * h(3) + 0.25 * up, r = 0.004 + 0.016 * h(4) ** 2 * (1.3 - up);
    parts.push(blob(r, r * (1 + 2.2 * up), r, [Math.cos(a) * d * 0.8, up * up * 0.8, Math.sin(a) * d * 1.3], 4));
  }
  return paint(merge(parts), () => foam);
}

/** Dolphins roll along at the surface and leap clear in an arc, nose up, over, and down again. */
const poseDolphin: Pose = (a, frame, out, time) => {
  const u = a.leap ?? 0;
  // Height of the body's middle over the water, and the way the nose points.
  const swim = Math.sin(a.gait * Math.PI * 2 * 0.5 + a.id);
  const y = u ? -0.5 + (LEAP_M + 0.5) * 4 * u * (1 - u) : -0.36 + 0.24 * swim;
  const pitch = u ? 0.95 * (1 - 2 * u) : 0.2 * Math.cos(a.gait * Math.PI + a.id);
  out[0].copy(frame).multiply(T.makeTranslation(0, y, 0)).multiply(Rm.makeRotationAxis(X, -pitch));
  const beat = u ? 0.35 * Math.sin(u * 9) + 0.2 * (2 * u - 1) : 0.4 * Math.sin(a.gait * Math.PI * 4 + a.id);
  joint(out[1], out[0], 0, 0.03, -0.6, beat);
  // Spray as it leaves the water and as it goes back in, a body's length on.
  const s = u <= 0 ? 0 : u < 0.4 ? Math.sin((u / 0.4) * Math.PI) : u > 0.72 ? Math.sin(((u - 0.72) / 0.28) * Math.PI * 0.75) : 0;
  const along = (u < 0.5 ? -u : 1 - u) * 5.2;
  out[2].copy(frame).multiply(T.makeTranslation(0, -0.06 - 0.25 * (1 - s), along)).multiply(Rm.makeRotationAxis(Yv, a.id + Math.floor(time * 0.2))).multiply(Rm.makeScale(0.5 + 0.9 * s, 0.2 + 1.1 * s, 0.5 + 0.9 * s));
  if (s <= 0) out[2].multiply(Rm.makeScale(0, 0, 0));
};

/** A midge: a speck (a few millimetres; drawn a little larger so a swarm reads at all). */
function midgeGeometry(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(0.009, 4, 3);
  g.deleteAttribute('uv');
  return paint(g, () => lin(0x15130f));
}
const poseMidge: Pose = (_a, frame, out) => {
  out[0].copy(frame);
};

// ---------------------------------------------------------------------------------------------- the view

const BUTTERFLY_TINTS = [0xe8892a, 0xf0e09a, 0x6d93dc, 0xd8553a].map((h) => lin(h));

type Shape = THREE.BufferGeometry | Record<string, THREE.BufferGeometry>;

/** Step 107: the shapes every planet's wildlife starts with, and Saltshore's, by name (shapesWorker.ts builds them ahead). */
export const ANIMAL_SHAPES = {
  mistWolf: () => wolfGeometry(),
  wardBison: () => guardianGeometry(0),
  wardLion: () => guardianGeometry(1),
  wardSerpent: () => guardianGeometry(2),
  wardOwl: () => guardianGeometry(3),
  deer: () => deerGeometry(),
  rabbit: () => rabbitGeometry(),
  crow: () => crowGeometry(),
  butterfly: () => butterflyGeometry(),
  hare: () => hareGeometry(),
  vulture: () => vultureGeometry(),
  lizard: () => lizardGeometry(),
  parrot: () => parrotGeometry(),
  monkey: () => monkeyGeometry(),
  frog: () => frogGeometry(),
  firefly: () => fireflyGeometry(),
  ostrich: () => ostrichGeometry(),
  snowHare: () => hareGeometry(true),
  ptarmigan: () => ptarmiganGeometry(),
  heron: () => heronGeometry(),
  marshFrog: () => frogGeometry(true),
  dragonfly: () => dragonflyGeometry(),
  midge: () => midgeGeometry(),
  blackLizard: () => blackLizardGeometry(),
  squirrel: () => squirrelGeometry(),
  goose: () => gooseGeometry(),
  eagle: () => eagleGeometry(),
  marmot: () => marmotGeometry(),
  ox: () => oxGeometry(),
};
export const SHORE_SHAPES = {
  crab: () => crabGeometry(),
  crabHole: () => crabHoleGeometry(),
  gull: () => gullGeometry(),
  turtle: () => turtleGeometry(),
  dolphin: () => dolphinGeometry(),
  splash: () => splashGeometry(),
};
type Shapes = typeof ANIMAL_SHAPES & typeof SHORE_SHAPES;

interface PackedGeometry { packed: true; attrs: [string, THREE.TypedArray, number, boolean][]; index: THREE.TypedArray | null; sphere: [number, number, number, number] | null }

/** A shape as plain numbers, to send between threads, and back. */
export function packShape(s: Shape): unknown {
  if (!(s instanceof THREE.BufferGeometry)) return Object.fromEntries(Object.entries(s).map(([k, g]) => [k, packShape(g)]));
  const b = s.boundingSphere;
  return {
    packed: true,
    attrs: Object.entries(s.attributes).map(([k, a]) => [k, a.array, a.itemSize, a.normalized]),
    index: s.index ? s.index.array : null,
    sphere: b ? [b.center.x, b.center.y, b.center.z, b.radius] : null,
  } as PackedGeometry;
}
export function unpackShape(p: unknown): Shape {
  if (!(p as PackedGeometry).packed) return Object.fromEntries(Object.entries(p as object).map(([k, g]) => [k, unpackShape(g) as THREE.BufferGeometry]));
  const { attrs, index, sphere } = p as PackedGeometry;
  const g = new THREE.BufferGeometry();
  for (const [k, a, n, norm] of attrs) g.setAttribute(k, new THREE.BufferAttribute(a, n, norm));
  if (index) g.setIndex(new THREE.BufferAttribute(index, 1));
  if (sphere) g.boundingSphere = new THREE.Sphere(new THREE.Vector3(sphere[0], sphere[1], sphere[2]), sphere[3]);
  return g;
}

/** The shape of this name: built ahead, else built now. */
export function shape<K extends keyof Shapes>(name: K): ReturnType<Shapes[K]> {
  const p = takeShape(name);
  return (p ? unpackShape(p) : { ...ANIMAL_SHAPES, ...SHORE_SHAPES }[name]()) as ReturnType<Shapes[K]>;
}

export class WildlifeView {
  readonly group = new THREE.Group();
  readonly brain: WildlifeBrain;
  /** Off (?wildlife=0, or tools that want an empty land). */
  enabled = true;
  private readonly parts = new Map<string, Part>();
  private readonly fst: FaceST = { face: 0, s: 0, t: 0 };
  private readonly treeCells = new Set<number>();
  private readonly villages: THREE.Vector3[] = [];
  private people = new Float32Array(1200);
  private peopleN = 0;
  private readonly frustum = new THREE.Frustum();
  private readonly pv = new THREE.Matrix4();
  private readonly tmpV = new THREE.Vector3();
  private readonly m = new THREE.Matrix4();
  private readonly mats: THREE.Matrix4[] = Array.from({ length: 12 }, () => new THREE.Matrix4());
  private readonly poses: Record<string, { parts: string[]; pose: Pose }>;
  /** Deer are skinned (one mesh each, bending at the joints), kept in pools by look. */
  private readonly deerGeo: Record<Skinned, THREE.BufferGeometry | null>;
  private readonly deerMat: THREE.Material;
  private readonly deerOf = new Map<number, SkinnedBody>();
  private readonly deerFree: SkinnedBody[] = [];
  private time = 0;
  /**
   * Whether the player sees a place now. An animal is drawn whole or not at all: hidden corner by corner, a bird crossing
   * the edge of sight was stretched into a dark pillar down to the planet's middle.
   */
  inSight: (x: number, y: number, z: number) => boolean = () => true;

  constructor(
    private readonly terrain: Terrain,
    trees: TreeList,
    private readonly ground: (x: number, y: number, z: number) => number,
  ) {
    this.group.name = 'wildlife';
    for (let t = 0; t < trees.count; t++) this.treeCells.add(trees.face[t] * S * S + trees.j[t] * S + trees.i[t]);
    for (let v = 0; v < villageCount(); v++) this.villages.push(villageDir(v));

    const solid = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 });
    solid.name = 'wildlife';
    const glossy = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.75, metalness: 0, side: THREE.DoubleSide });
    glossy.name = 'wildlife-feathers';
    const add = (name: string, g: THREE.BufferGeometry, mat: THREE.Material, count: number, shadow: boolean): void => {
      const mesh = new THREE.InstancedMesh(g, mat, count);
      mesh.name = `wild-${name}`;
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, new THREE.Color(1, 1, 1));
      this.group.add(mesh);
      this.parts.set(name, { mesh, n: 0 });
    };
    const dg = shape('deer');
    // (Step 81: the antelope's body is built the first time one appears: most planets have no desert.)
    this.deerGeo = { hind: dg.hind, stag: dg.stag, antelope: null, zebra: null, caribou: null, goat: null };
    this.deerMat = solid;
    const r = shape('rabbit');
    add('rabbit.body', r.body, solid, WILDLIFE_RULES.rabbit.max, false);
    add('rabbit.head', r.head, solid, WILDLIFE_RULES.rabbit.max, false);
    const c = shape('crow');
    add('crow.body', c.body, glossy, WILDLIFE_RULES.crow.max, false);
    add('crow.wingL', c.wingL, glossy, WILDLIFE_RULES.crow.max, false);
    add('crow.wingR', c.wingR, glossy, WILDLIFE_RULES.crow.max, false);
    add('crow.legs', c.legs, solid, WILDLIFE_RULES.crow.max, false);
    const b = shape('butterfly');
    const painted = new THREE.MeshStandardNodeMaterial({ map: butterflyTexture(), alphaTest: 0.5, roughness: 0.75, metalness: 0, side: THREE.DoubleSide });
    painted.name = 'wildlife-butterfly';
    add('butterfly.wingL', b.wingL, painted, WILDLIFE_RULES.butterfly.max, false);
    add('butterfly.wingR', b.wingR, painted, WILDLIFE_RULES.butterfly.max, false);
    add('butterfly.body', b.body, solid, WILDLIFE_RULES.butterfly.max, false);
    // Step 81: the Sunscar's animals (small: built for every planet, drawn only where there is desert).
    const h = shape('hare');
    add('hare.body', h.body, solid, WILDLIFE_RULES.hare.max, false);
    add('hare.head', h.head, solid, WILDLIFE_RULES.hare.max, false);
    const vg = shape('vulture');
    add('vulture.body', vg.body, glossy, WILDLIFE_RULES.vulture.max, false);
    add('vulture.wingL', vg.wingL, glossy, WILDLIFE_RULES.vulture.max, false);
    add('vulture.wingR', vg.wingR, glossy, WILDLIFE_RULES.vulture.max, false);
    add('lizard', shape('lizard'), solid, WILDLIFE_RULES.lizard.max, false);
    // Step 83: the Greenwild's.
    const pg = shape('parrot');
    add('parrot.body', pg.body, glossy, WILDLIFE_RULES.parrot.max, false);
    add('parrot.wingL', pg.wingL, glossy, WILDLIFE_RULES.parrot.max, false);
    add('parrot.wingR', pg.wingR, glossy, WILDLIFE_RULES.parrot.max, false);
    add('parrot.legs', pg.legs, solid, WILDLIFE_RULES.parrot.max, false);
    const mg = shape('monkey');
    add('monkey.body', mg.body, solid, WILDLIFE_RULES.monkey.max, false);
    add('monkey.head', mg.head, solid, WILDLIFE_RULES.monkey.max, false);
    add('frog', shape('frog'), glossy, WILDLIFE_RULES.frog.max, false);
    add('morpho.wingL', b.wingL, painted, WILDLIFE_RULES.morpho.max, false);
    add('morpho.wingR', b.wingR, painted, WILDLIFE_RULES.morpho.max, false);
    add('morpho.body', b.body, solid, WILDLIFE_RULES.morpho.max, false);
    const glow = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(4.5, 6, 1.3) });
    glow.name = 'wildlife-firefly';
    add('firefly', shape('firefly'), glow, WILDLIFE_RULES.firefly.max, false);
    // Step 85: the Goldgrass's (the zebra is skinned, on the deer's bones: built the first time one appears).
    const og = shape('ostrich');
    add('ostrich.body', og.body, solid, WILDLIFE_RULES.ostrich.max, true);
    add('ostrich.neck', og.neck, solid, WILDLIFE_RULES.ostrich.max, true);
    add('ostrich.legL', og.legL, solid, WILDLIFE_RULES.ostrich.max, true);
    add('ostrich.legR', og.legR, solid, WILDLIFE_RULES.ostrich.max, true);
    add('starling.body', c.body, glossy, WILDLIFE_RULES.starling.max, false);
    add('starling.wingL', c.wingL, glossy, WILDLIFE_RULES.starling.max, false);
    add('starling.wingR', c.wingR, glossy, WILDLIFE_RULES.starling.max, false);
    add('starling.legs', c.legs, solid, WILDLIFE_RULES.starling.max, false);
    // Step 86: the Frostmoor's (the caribou is skinned, on the deer's bones: built the first time one appears). Ravens
    // are the crow's shape drawn larger.
    const sh = shape('snowHare');
    add('snowhare.body', sh.body, solid, WILDLIFE_RULES.snowhare.max, false);
    add('snowhare.head', sh.head, solid, WILDLIFE_RULES.snowhare.max, false);
    add('raven.body', c.body, glossy, WILDLIFE_RULES.raven.max, false);
    add('raven.wingL', c.wingL, glossy, WILDLIFE_RULES.raven.max, false);
    add('raven.wingR', c.wingR, glossy, WILDLIFE_RULES.raven.max, false);
    add('raven.legs', c.legs, solid, WILDLIFE_RULES.raven.max, false);
    const tg = shape('ptarmigan');
    add('ptarmigan.body', tg.body, solid, WILDLIFE_RULES.ptarmigan.max, false);
    add('ptarmigan.wingL', tg.wingL, solid, WILDLIFE_RULES.ptarmigan.max, false);
    add('ptarmigan.wingR', tg.wingR, solid, WILDLIFE_RULES.ptarmigan.max, false);
    add('ptarmigan.legs', tg.legs, solid, WILDLIFE_RULES.ptarmigan.max, false);
    // Step 90: the Mirefen's.
    const hg = shape('heron');
    add('heron.body', hg.body, solid, WILDLIFE_RULES.heron.max, true);
    add('heron.wingL', hg.wingL, glossy, WILDLIFE_RULES.heron.max, true);
    add('heron.wingR', hg.wingR, glossy, WILDLIFE_RULES.heron.max, true);
    add('heron.legs', hg.legs, solid, WILDLIFE_RULES.heron.max, true);
    add('marshfrog', shape('marshFrog'), glossy, WILDLIFE_RULES.marshfrog.max, false);
    const df = shape('dragonfly');
    const gauze = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.3, metalness: 0, side: THREE.DoubleSide, transparent: true, opacity: 0.4, depthWrite: false });
    gauze.name = 'wildlife-dragonfly-wings';
    add('dragonfly.body', df.body, glossy, WILDLIFE_RULES.dragonfly.max, false);
    add('dragonfly.wingL', df.wingL, gauze, WILDLIFE_RULES.dragonfly.max, false);
    add('dragonfly.wingR', df.wingR, gauze, WILDLIFE_RULES.dragonfly.max, false);
    add('midge', shape('midge'), solid, WILDLIFE_RULES.midge.max, false);
    // Step 92: the Ashlands' (ravens are the tundra's).
    add('blacklizard', shape('blackLizard'), glossy, WILDLIFE_RULES.blacklizard.max, false);
    const mothWings = new THREE.MeshStandardNodeMaterial({ map: mothTexture(), alphaTest: 0.5, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
    mothWings.name = 'wildlife-ashmoth';
    add('ashmoth.wingL', b.wingL, mothWings, WILDLIFE_RULES.ashmoth.max, false);
    add('ashmoth.wingR', b.wingR, mothWings, WILDLIFE_RULES.ashmoth.max, false);
    add('ashmoth.body', b.body, solid, WILDLIFE_RULES.ashmoth.max, false);

    // Step 94: Emberleaf's (its deer are the Greenwood's).
    const qg = shape('squirrel');
    add('squirrel.body', qg.body, solid, WILDLIFE_RULES.squirrel.max, false);
    add('squirrel.head', qg.head, solid, WILDLIFE_RULES.squirrel.max, false);
    const gg = shape('goose');
    add('goose.body', gg.body, solid, WILDLIFE_RULES.goose.max, true);
    add('goose.neck', gg.neck, solid, WILDLIFE_RULES.goose.max, true);
    add('goose.wingL', gg.wingL, glossy, WILDLIFE_RULES.goose.max, true);
    add('goose.wingR', gg.wingR, glossy, WILDLIFE_RULES.goose.max, true);
    add('goose.legs', gg.legs, solid, WILDLIFE_RULES.goose.max, false);

    // Step 96: Stonecrown's (the goat is skinned, on the deer's bones: built the first time one appears).
    const eg = shape('eagle');
    add('eagle.body', eg.body, glossy, WILDLIFE_RULES.eagle.max, false);
    add('eagle.wingL', eg.wingL, glossy, WILDLIFE_RULES.eagle.max, false);
    add('eagle.wingR', eg.wingR, glossy, WILDLIFE_RULES.eagle.max, false);
    const mm = shape('marmot');
    add('marmot.body', mm.body, solid, WILDLIFE_RULES.marmot.max, false);
    add('marmot.head', mm.head, solid, WILDLIFE_RULES.marmot.max, false);

    // Step 98: Saltshore's (built only where the planet has it: they are the finest meshes here).
    if (terrain.map.kind.some((f) => f.includes(SALTSHORE))) {
      const cg = shape('crab');
      add('crab.body', cg.body, glossy, WILDLIFE_RULES.crab.max, false);
      add('crab.legsA', cg.legsA, solid, WILDLIFE_RULES.crab.max, false);
      add('crab.legsB', cg.legsB, solid, WILDLIFE_RULES.crab.max, false);
      add('crab.hole', shape('crabHole'), solid, WILDLIFE_RULES.crab.max, false);
      const ug = shape('gull');
      add('gull.body', ug.body, solid, WILDLIFE_RULES.gull.max, false);
      add('gull.wingL', ug.wingL, glossy, WILDLIFE_RULES.gull.max, false);
      add('gull.wingR', ug.wingR, glossy, WILDLIFE_RULES.gull.max, false);
      add('gull.legs', ug.legs, solid, WILDLIFE_RULES.gull.max, false);
      const tu = shape('turtle');
      const wetSkin = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.45, metalness: 0 });
      wetSkin.name = 'wildlife-wet';
      add('turtle.body', tu.body, wetSkin, WILDLIFE_RULES.turtle.max, true);
      add('turtle.flipL', tu.flipL, wetSkin, WILDLIFE_RULES.turtle.max, true);
      add('turtle.flipR', tu.flipR, wetSkin, WILDLIFE_RULES.turtle.max, true);
      const dl = shape('dolphin');
      const slick = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.34, metalness: 0 });
      slick.name = 'wildlife-dolphin';
      add('dolphin.body', dl.body, slick, WILDLIFE_RULES.dolphin.max, true);
      add('dolphin.tail', dl.tail, slick, WILDLIFE_RULES.dolphin.max, true);
      add('dolphin.splash', shape('splash'), solid, WILDLIFE_RULES.dolphin.max, false);
    }
    this.poses = {
      rabbit: { parts: ['rabbit.body', 'rabbit.head'], pose: poseRabbit },
      crow: { parts: ['crow.body', 'crow.wingL', 'crow.wingR', 'crow.legs'], pose: poseCrow },
      butterfly: { parts: ['butterfly.wingL', 'butterfly.wingR', 'butterfly.body'], pose: poseButterfly },
      hare: { parts: ['hare.body', 'hare.head'], pose: poseRabbit },
      vulture: { parts: ['vulture.body', 'vulture.wingL', 'vulture.wingR'], pose: poseVulture },
      lizard: { parts: ['lizard'], pose: poseLizard },
      parrot: { parts: ['parrot.body', 'parrot.wingL', 'parrot.wingR', 'parrot.legs'], pose: poseCrow },
      monkey: { parts: ['monkey.body', 'monkey.head'], pose: poseMonkey },
      frog: { parts: ['frog'], pose: poseFrog },
      morpho: { parts: ['morpho.wingL', 'morpho.wingR', 'morpho.body'], pose: poseButterfly },
      firefly: { parts: ['firefly'], pose: poseFirefly },
      ostrich: { parts: ['ostrich.body', 'ostrich.neck', 'ostrich.legL', 'ostrich.legR'], pose: poseOstrich },
      starling: { parts: ['starling.body', 'starling.wingL', 'starling.wingR', 'starling.legs'], pose: poseCrow },
      snowhare: { parts: ['snowhare.body', 'snowhare.head'], pose: poseRabbit },
      raven: { parts: ['raven.body', 'raven.wingL', 'raven.wingR', 'raven.legs'], pose: poseCrow },
      ptarmigan: { parts: ['ptarmigan.body', 'ptarmigan.wingL', 'ptarmigan.wingR', 'ptarmigan.legs'], pose: poseCrow },
      heron: { parts: ['heron.body', 'heron.wingL', 'heron.wingR', 'heron.legs'], pose: poseHeron },
      marshfrog: { parts: ['marshfrog'], pose: poseFrog },
      dragonfly: { parts: ['dragonfly.body', 'dragonfly.wingL', 'dragonfly.wingR'], pose: poseDragonfly },
      midge: { parts: ['midge'], pose: poseMidge },
      ashmoth: { parts: ['ashmoth.wingL', 'ashmoth.wingR', 'ashmoth.body'], pose: poseButterfly },
      blacklizard: { parts: ['blacklizard'], pose: poseLizard },
      squirrel: { parts: ['squirrel.body', 'squirrel.head'], pose: poseSquirrel },
      goose: { parts: ['goose.body', 'goose.neck', 'goose.wingL', 'goose.wingR', 'goose.legs'], pose: poseGoose },
      eagle: { parts: ['eagle.body', 'eagle.wingL', 'eagle.wingR'], pose: poseVulture },
      marmot: { parts: ['marmot.body', 'marmot.head'], pose: poseMarmot },
      crab: { parts: ['crab.body', 'crab.legsA', 'crab.legsB', 'crab.hole'], pose: poseCrab },
      gull: { parts: ['gull.body', 'gull.wingL', 'gull.wingR', 'gull.legs'], pose: poseGull },
      turtle: { parts: ['turtle.body', 'turtle.flipL', 'turtle.flipR'], pose: poseTurtle },
      dolphin: { parts: ['dolphin.body', 'dolphin.tail', 'dolphin.splash'], pose: poseDolphin },
    };

    const env: WildEnv = {
      ground: (x, y, z) => this.ground(x, y, z),
      open: (x, y, z) => this.open(x, y, z),
      deep: (x, y, z) => {
        const f = dirToFace(x, y, z, this.fst);
        return this.terrain.heights[f.face][Math.round(f.t) * S + Math.round(f.s)] < -220;
      },
      kind: (x, y, z) => {
        const f = dirToFace(x, y, z, this.fst);
        return this.terrain.terrainAt(f.face, Math.round(f.t) * S + Math.round(f.s));
      },
      seen: (x, y, z) => {
        const h = this.ground(x, y, z);
        this.tmpV.set(x, y, z).normalize().multiplyScalar(R + h + 1);
        return this.frustum.containsPoint(this.tmpV);
      },
    };
    this.brain = new WildlifeBrain(env, R);
    const perch = terrain.highland?.perch;
    if (perch) {
      const q = spherifyInt(cubePos(perch.face, perch.ci, perch.cj)), l = Math.hypot(q[0], q[1], q[2]);
      this.brain.perch = [q[0] / l, q[1] / l, q[2] / l];
    }
  }

  /** The skinned deer drawing an animal (from the pool, or new). */
  private deer(a: Animal): SkinnedBody {
    let d = this.deerOf.get(a.id);
    if (d) return d;
    const look: Skinned = a.sp === 'antelope' ? 'antelope' : a.sp === 'zebra' ? 'zebra' : a.sp === 'caribou' ? 'caribou' : a.sp === 'goat' ? 'goat' : a.stag ? 'stag' : 'hind';
    const i = this.deerFree.findIndex((f) => f.look === look);
    if (i >= 0) d = this.deerFree.splice(i, 1)[0];
    else {
      const bones = deerBones();
      const geo = this.deerGeo[look] ?? (this.deerGeo[look] = look === 'zebra' ? zebraGeometry() : look === 'caribou' ? caribouGeometry() : look === 'goat' ? goatGeometry() : antelopeGeometry());
      const mesh = new THREE.SkinnedMesh(geo, this.deerMat);
      mesh.name = `wild-${look}`;
      mesh.add(bones[0]);
      mesh.updateMatrixWorld(true);
      mesh.bind(new THREE.Skeleton(bones));
      mesh.matrixAutoUpdate = false;
      // (Left out of a view it is not in; half as far again as it stands still, for a leap or a rearing head.)
      if (!geo.boundingSphere) geo.computeBoundingSphere();
      mesh.boundingSphere = geo.boundingSphere!.clone();
      mesh.boundingSphere.radius *= 1.6;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      d = { mesh, bones, look };
    }
    d.mesh.visible = true;
    this.deerOf.set(a.id, d);
    return d;
  }

  /** Open land: dry, gentle, not on a tree's cell, away from the villages. */
  private open(x: number, y: number, z: number): boolean {
    const f = dirToFace(x, y, z, this.fst);
    const i = Math.round(f.s), j = Math.round(f.t);
    const k = j * S + i;
    if (this.terrain.wet(f.face, k) < 25) return false;
    if (this.treeCells.has(f.face * S * S + k)) return false;
    const h = this.ground(x, y, z);
    if (h < 0.3) return false;
    // Slope: the ground a metre and a half either way.
    const l = Math.hypot(x, y, z), e = 1.5 / R;
    const ax = Math.abs(x) < 0.9 * l ? [1, 0, 0] : [0, 1, 0];
    const tx = (y * ax[2] - z * ax[1]) / l, ty = (z * ax[0] - x * ax[2]) / l, tz = (x * ax[1] - y * ax[0]) / l;
    const tl = Math.hypot(tx, ty, tz);
    const ux = x / l, uy = y / l, uz = z / l;
    const h1 = this.ground(ux + (tx / tl) * e, uy + (ty / tl) * e, uz + (tz / tl) * e);
    if (Math.abs(h1 - h) > 1.1) return false;
    // (Step 98: and along the other axis, or deer graze on the sea cliffs' faces.)
    const bx = (uy * tz - uz * ty) / tl, by = (uz * tx - ux * tz) / tl, bz = (ux * ty - uy * tx) / tl;
    if (Math.abs(this.ground(ux + bx * e, uy + by * e, uz + bz * e) - h) > 1.1) return false;
    for (const v of this.villages) {
      const dx = v.x - ux, dy = v.y - uy, dz = v.z - uz;
      if ((dx * dx + dy * dy + dz * dz) * R * R < VILLAGE_CLEAR_M * VILLAGE_CLEAR_M) return false;
    }
    return true;
  }

  /** People positions for the animals to shy from (unit directions; hidden people are left out by the caller). */
  setPeople(n: number, fill: (out: Float32Array) => number): void {
    if (this.people.length < n * 3) this.people = new Float32Array(n * 3 + 300);
    this.peopleN = fill(this.people);
  }

  update(dt: number, camera: THREE.PerspectiveCamera, focus: THREE.Vector3, altitude: number, spanM: number, sunDir: THREE.Vector3): void {
    this.time += dt;
    this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pv, camera.coordinateSystem, camera.reversedDepth);
    const f = this.tmpV.copy(focus).normalize();
    const night = sunDir.dot(f) < -0.08;
    this.brain.update(dt, {
      focus: [f.x, f.y, f.z],
      radiusM: this.enabled ? Math.max(45, Math.min(130, spanM * 0.85)) : 0,
      altitude,
      people: this.people,
      peopleN: this.peopleN,
      night,
    });
    this.draw();
  }

  private draw(): void {
    for (const p of this.parts.values()) p.n = 0;
    const up = new THREE.Vector3(), fwd = new THREE.Vector3(), right = new THREE.Vector3(), pos = new THREE.Vector3();
    const col = new THREE.Color();
    const seen = new Set<number>();
    for (const a of this.brain.animals) {
      if (!this.inSight(a.p[0], a.p[1], a.p[2])) continue;
      up.set(a.p[0], a.p[1], a.p[2]);
      fwd.set(a.h[0], a.h[1], a.h[2]);
      let g = this.ground(up.x, up.y, up.z);
      if (a.sp === 'eagle') g = a.under = a.under === undefined ? g : a.under + (g - a.under) * 0.01;
      // Step 98: dolphins ride the sea's surface; a turtle that has reached the water floats.
      if (a.sp === 'dolphin') g = 0;
      else if (a.sp === 'turtle') g = Math.max(g, -0.2);
      // Walkers lean with the slope (nose up going uphill); fliers bank into their turns.
      if (WALKERS.has(a.sp)) {
        const s = (isDeerLike(a.sp) || a.sp === 'ostrich' ? 0.6 : a.sp === 'lizard' || a.sp === 'blacklizard' || a.sp === 'frog' || a.sp === 'marshfrog' ? 0.06 : a.sp === 'turtle' ? 0.45 : 0.12) / R;
        const hf = this.ground(up.x + fwd.x * s, up.y + fwd.y * s, up.z + fwd.z * s);
        const hb = this.ground(up.x - fwd.x * s, up.y - fwd.y * s, up.z - fwd.z * s);
        const want = Math.atan2(hf - hb, 2 * s * R);
        a.pitch += (Math.max(-0.5, Math.min(0.5, want)) - a.pitch) * 0.2;
      } else a.pitch = isBird(a.sp) && a.state !== PASS ? Math.max(-0.4, Math.min(0.4, (a.altGoal - a.alt) * 0.08)) : 0;
      right.crossVectors(up, fwd).normalize();
      // Pitch about the right axis.
      const cp = Math.cos(a.pitch), sp = Math.sin(a.pitch);
      const f2 = fwd.clone().multiplyScalar(cp).addScaledVector(up, sp);
      const u2 = up.clone().multiplyScalar(cp).addScaledVector(fwd, -sp);
      let r2 = right;
      let u3 = u2;
      if ((isBird(a.sp) || isSoarer(a.sp)) && a.alt > 0.3) {
        // Bank: roll about the forward axis.
        const roll = -a.turn * (isSoarer(a.sp) ? 1.2 : 0.5);
        const cr = Math.cos(roll), sr = Math.sin(roll);
        r2 = right.clone().multiplyScalar(cr).addScaledVector(u2, sr);
        u3 = u2.clone().multiplyScalar(cr).addScaledVector(right, -sr);
      }
      const lift = isBird(a.sp) && a.alt < 0.05 && a.sp !== 'heron' && a.sp !== 'goose' && a.sp !== 'gull' ? 0.12 : 0;
      pos.copy(up).multiplyScalar(R + g + a.alt + lift);
      const s = a.scale * (0.3 + 0.7 * a.grow) * (a.sp === 'morpho' ? MORPHO_SCALE : a.sp === 'starling' ? STARLING_SCALE : a.sp === 'raven' ? RAVEN_SCALE : a.sp === 'ptarmigan' ? PTARMIGAN_SCALE : a.sp === 'ashmoth' ? ASHMOTH_SCALE : a.sp === 'squirrel' ? SQUIRREL_SCALE : a.sp === 'marmot' ? MARMOT_SCALE : a.sp === 'eagle' ? EAGLE_SCALE : a.sp === 'crab' ? CRAB_SCALE : a.sp === 'gull' ? GULL_SCALE : a.sp === 'turtle' ? TURTLE_SCALE : 1);
      this.m.makeBasis(r2, u3, f2).scale(this.tmpV.set(s, s, s)).setPosition(pos);
      if (isDeerLike(a.sp)) {
        const d = this.deer(a);
        d.mesh.matrix.copy(this.m);
        d.mesh.matrixWorldNeedsUpdate = true;
        poseDeer(a, d.bones, this.time);
        seen.add(a.id);
        continue;
      }
      const rig = this.poses[a.sp];
      rig.pose(a, this.m, this.mats, this.time);
      if (a.sp === 'crab') {
        // Its hole stays where it is while it wanders.
        up.set(a.home[0], a.home[1], a.home[2]);
        right.crossVectors(up, fwd.set(0.37, 0.61, 0.7)).normalize();
        fwd.crossVectors(right, up);
        this.mats[3].makeBasis(right, up, fwd).scale(this.tmpV.setScalar(CRAB_SCALE * a.scale * a.grow)).setPosition(pos.copy(up).multiplyScalar(R + this.ground(up.x, up.y, up.z)));
      }
      if (a.sp === 'butterfly') col.copy(BUTTERFLY_TINTS[(a.tint * BUTTERFLY_TINTS.length) | 0]);
      else if (a.sp === 'morpho') col.copy(MORPHO_BLUE);
      else if (a.sp === 'starling') col.copy(STARLING_TINT).multiplyScalar(0.85 + 0.3 * a.tint);
      else if (a.sp === 'firefly') col.setScalar(1);
      else if (a.sp === 'raven') col.setScalar(0.5 + 0.1 * a.tint);
      else col.setScalar(0.9 + 0.2 * a.tint);
      for (let i = 0; i < rig.parts.length; i++) {
        const part = this.parts.get(rig.parts[i]);
        if (!part || part.n >= part.mesh.instanceMatrix.count) continue;
        part.mesh.setMatrixAt(part.n, this.mats[i]);
        part.mesh.setColorAt(part.n, col);
        part.n++;
      }
    }
    // Deer that left: back to their pool.
    for (const [id, d] of this.deerOf)
      if (!seen.has(id)) {
        d.mesh.visible = false;
        this.deerOf.delete(id);
        this.deerFree.push(d);
      }
    for (const p of this.parts.values()) {
      p.mesh.count = p.n;
      if (p.n) {
        p.mesh.instanceMatrix.needsUpdate = true;
        if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------- poses

const T = new THREE.Matrix4(), Rm = new THREE.Matrix4();
const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1), Yv = new THREE.Vector3(0, 1, 0);
/** out = base * translate(x, y, z) * rotX(ax) (* rotZ(az)). */
function joint(out: THREE.Matrix4, base: THREE.Matrix4, x: number, y: number, z: number, ax: number, az = 0, ay = 0): THREE.Matrix4 {
  out.copy(base).multiply(T.makeTranslation(x, y, z));
  if (ay) out.multiply(Rm.makeRotationAxis(Yv, ay));
  if (az) out.multiply(Rm.makeRotationAxis(Z, az));
  if (ax) out.multiply(Rm.makeRotationAxis(X, ax));
  return out;
}

/** Poses a deer's bones (rest angles plus gait, grazing, alertness). */
export function poseDeer(a: Pick<Animal, 'id' | 'speed' | 'gait' | 'head'>, bones: THREE.Bone[], time: number): void {
  const run = Math.min(1, Math.max(0, (a.speed - 2.5) / 3));
  const walk = Math.min(1, a.speed / 1.0);
  const ph = a.gait * Math.PI * 2;
  // Body: a gentle bob walking, a rocking bound running; the forehand dips to graze.
  const graze = Math.max(0, a.head);
  const bob = walk * (1 - run) * 0.015 * Math.sin(ph * 2) + run * 0.09 * Math.sin(ph);
  const rock = run * 0.1 * Math.cos(ph);
  bones[0].position.y = DEER_BONES[0].pos[1] + bob - graze * 0.05;
  bones[0].rotation.x = rock + graze * 0.07;
  // Neck and head: up and alert (head < 0), down at the grass (1), stretched forward running.
  const look = Math.max(0, -a.head);
  const neckA = THREE.MathUtils.lerp(DEER_REST[1], 2.8, graze) - look * 0.35 + run * 0.45;
  const headAbs = THREE.MathUtils.lerp(0.3, 1.75, graze) - look * 0.15 + run * 0.25;
  const chew = graze > 0.8 ? 0.04 * Math.sin(time * 7 + a.id) : 0;
  bones[1].rotation.x = neckA;
  bones[2].rotation.x = headAbs - neckA + chew;
  // Legs: walk = four-beat (LH, LF, RH, RF); run = bounding (forelegs together, hind legs together).
  const off = [THREE.MathUtils.lerp(0.25, 0.0, run), THREE.MathUtils.lerp(0.75, 0.08, run), THREE.MathUtils.lerp(0.0, 0.5, run), THREE.MathUtils.lerp(0.5, 0.58, run)];
  const amp = walk * THREE.MathUtils.lerp(0.3, 0.8, run);
  const knee = walk * THREE.MathUtils.lerp(0.6, 1.4, run);
  for (let i = 0; i < 4; i++) {
    const front = i < 2;
    const u = [3, 5, 7, 9][i];
    const p = ph + off[i] * Math.PI * 2;
    const swing = -amp * Math.sin(p);
    const lift = Math.max(0, Math.cos(p)) * knee;
    bones[u].rotation.x = DEER_REST[u] + swing - (front ? graze * 0.07 : 0);
    // Forelegs fold at the knee (foot back), hind legs flex at the hock.
    bones[u + 1].rotation.x = DEER_REST[u + 1] + (front ? lift : -lift * 0.8);
  }
}

const poseRabbit: Pose = (a, frame, out, time) => {
  // Hops: the body arcs up and pitches; sitting alert, it rears up on its haunches.
  const moving = Math.min(1, a.speed / 0.8);
  const ph = a.gait % 1;
  const hop = moving * Math.sin(Math.PI * ph);
  const lift = hop * (a.speed > 2 ? 0.22 : 0.08);
  const pitch = moving * 0.35 * Math.cos(Math.PI * ph) - (a.state === ALERT ? 0.55 : 0);
  out[0].copy(frame).multiply(T.makeTranslation(0, lift, -0.08)).multiply(Rm.makeRotationAxis(X, pitch)).multiply(T.makeTranslation(0, 0, 0.08));
  const nibble = a.state === GRAZE ? 0.25 + 0.08 * Math.sin(time * 11 + a.id) : a.state === ALERT ? -0.35 : 0;
  joint(out[1], out[0], 0, 0.15, 0.1, nibble);
};

/** Step 83: monkeys lope on all fours (the body rocks), sit up when alert, and look about. */
const poseMonkey: Pose = (a, frame, out, time) => {
  const moving = Math.min(1, a.speed / 0.6);
  const ph = a.gait % 1;
  const lift = moving * Math.abs(Math.sin(Math.PI * ph)) * (a.speed > 2 ? 0.1 : 0.035);
  const pitch = moving * 0.18 * Math.cos(Math.PI * 2 * ph) - (a.state === ALERT ? 0.5 : 0);
  out[0].copy(frame).multiply(T.makeTranslation(0, lift, -0.12)).multiply(Rm.makeRotationAxis(X, pitch)).multiply(T.makeTranslation(0, 0, 0.12));
  const look = a.state === GRAZE ? 0.35 * Math.sin(time * 1.3 + a.id) : 0;
  joint(out[1], out[0], 0, 0.36, 0.2, a.state === GRAZE ? 0.3 * a.head : -0.1, 0, look);
};

/** Frogs sit still, and hop: the body arcs up off the ground. */
const poseFrog: Pose = (a, frame, out) => {
  const moving = Math.min(1, a.speed / 0.5);
  const hop = moving * Math.abs(Math.sin(Math.PI * (a.gait % 1)));
  out[0].copy(frame).multiply(T.makeTranslation(0, hop * 0.06, 0)).multiply(Rm.makeRotationAxis(X, -hop * 0.4));
};

/** Fireflies blink: bright for a moment every couple of seconds, a faint glow between. */
const poseFirefly: Pose = (a, frame, out, time) => {
  const ph = (time * 0.45 + a.id * 0.37) % 1;
  const on = ph < 0.18 ? Math.sin((ph / 0.18) * Math.PI) : 0;
  out[0].copy(frame).multiply(Rm.makeScale(0.45 + on, 0.45 + on, 0.45 + on));
};

const poseCrow: Pose = (a, frame, out, time) => {
  const flying = a.alt > 0.15 || a.state === FLY || a.state === PASS || (a.state === LAND && a.alt > 0.05);
  const peck = a.state === GRAZE && !flying ? a.head * 0.6 : 0;
  out[0].copy(frame).multiply(Rm.makeRotationAxis(X, peck));
  let flap: number;
  let fold = 0;
  if (flying) {
    // Steady rowing beats; a glide now and then when circling or crossing high.
    const glide = a.state === PASS || a.state === FLY ? Math.max(0, Math.sin(time * 0.7 + a.id)) : 0;
    flap = (1 - glide) * 0.75 * Math.sin(time * 18 + a.id) + 0.05;
  } else {
    flap = 0.25;
    fold = 1;
  }
  joint(out[1], out[0], -0.04, 0.03, 0.04, fold * 0.15, -flap, -fold * 1.35);
  joint(out[2], out[0], 0.04, 0.03, 0.04, fold * 0.15, flap, fold * 1.35);
  if (!flying) {
    // (On the ground the body's own folded wings show.)
    out[1].multiply(Rm.makeScale(0, 0, 0));
    out[2].multiply(Rm.makeScale(0, 0, 0));
  }
  out[3].copy(out[0]);
  if (flying) out[3].multiply(Rm.makeScale(0, 0, 0));
};

const poseButterfly: Pose = (a, frame, out, time) => {
  const beat = Math.sin(time * 26 + a.id * 1.7);
  const open = a.state === FLEE ? 1 : 0.85;
  const ang = 0.15 + open * 0.65 * (beat * 0.5 + 0.5) * 1.6;
  joint(out[0], frame, 0, 0, 0, 0, -ang);
  joint(out[1], frame, 0, 0, 0, 0, ang);
  out[2].copy(frame);
};


const poseVulture: Pose = (a, frame, out, time) => {
  // Soaring: wings held out in a shallow V, primaries flexing; a few slow deep beats now and then.
  out[0].copy(frame);
  const beat = Math.max(0, Math.sin(time * 0.31 + a.id * 2.1)) > 0.97 ? Math.sin(time * 6 + a.id) * 0.5 : 0;
  const flap = 0.12 + beat + 0.03 * Math.sin(time * 1.3 + a.id);
  joint(out[1], out[0], -0.1, 0.05, 0.03, 0, -flap);
  joint(out[2], out[0], 0.1, 0.05, 0.03, 0, flap);
};

const poseLizard: Pose = (a, frame, out) => {
  // Running: the body swings side to side; basking: push-ups (the front rises).
  const moving = Math.min(1, a.speed / 0.5);
  const sway = moving * 0.35 * Math.sin(a.gait * Math.PI * 2);
  out[0].copy(frame).multiply(Rm.makeRotationAxis(Yv, sway)).multiply(T.makeTranslation(0, 0, -0.04)).multiply(Rm.makeRotationAxis(X, -0.22 * a.head)).multiply(T.makeTranslation(0, 0, 0.04));
};
