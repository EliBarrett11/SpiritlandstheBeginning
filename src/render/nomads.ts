/**
 * The Wanderers' things (2026-12-29): the tall gnarled staff each of them carries, and the camps where their bands rest:
 * a small fire in a ring of stones, furs laid out to sleep on, a low windbreak of hide on poles, a bundle, and a thin
 * trail of smoke that shows from afar, even over land the player does not see (the rules say which: Wild.smokeFrom).
 * Only a look: nothing here blocks anyone. A camp grows as a band settles and is gone soon after it moves on.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CampfireSpot } from './campfireFx';
import type { FireSource } from './fireLight';
import { smokeMask, throughFog } from './fogTint';
import { seaTime } from './sea';
import { R } from './terrainMath';
import { CUTOUT_LAYER, uWind } from './trees';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

// ---------------------------------------------------------------- the staff

/** The staff's length (m), and how far above its foot the hand holds it (tools/nomad.mjs in the people repo has the same). */
export const STAFF_LONG = 1.78, STAFF_HOLD = 1.15;
/** The painting's outline (u8_stick_prof.json): from the top down, every 1/40 of it: the wood's middle and its width, as parts of the picture's. */
const PROF: readonly (readonly [number, number])[] = [
  [0.827, 0.05], [0.845, 0.252], [0.739, 0.217], [0.449, 0.673], [0.37, 0.513], [0.299, 0.354], [0.299, 0.389], [0.299, 0.425], [0.341, 0.465], [0.319, 0.42],
  [0.314, 0.376], [0.294, 0.363], [0.254, 0.336], [0.254, 0.336], [0.292, 0.341], [0.314, 0.358], [0.266, 0.332], [0.224, 0.327], [0.204, 0.341], [0.259, 0.363],
  [0.35, 0.367], [0.431, 0.381], [0.436, 0.398], [0.465, 0.376], [0.469, 0.314], [0.469, 0.305], [0.471, 0.336], [0.462, 0.363], [0.42, 0.323], [0.383, 0.31],
  [0.352, 0.319], [0.316, 0.381], [0.341, 0.323], [0.361, 0.319], [0.385, 0.35], [0.368, 0.314], [0.354, 0.305], [0.341, 0.305], [0.336, 0.323], [0.343, 0.301], [0.389, 0.12],
];
/** The staff: +Y up it, its origin where the hand holds it (m), textured with its painting. */
export function staffGeometry(sides = 10): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  // (The painting's own width at this length; the wood itself a little slimmer, so a hand closes round it.)
  const W = STAFF_LONG * (226 / 2134), at = PROF[14][0];
  PROF.forEach(([c, w], k) => {
    const t = k / (PROF.length - 1), y = STAFF_LONG * (1 - t) - STAFF_HOLD, r = Math.max(0.004, w * W * 0.5 * 0.68), x = (c - at) * W * 0.8;
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      pos.push(x + Math.cos(a) * r, y, Math.sin(a) * r * 0.86);
      // (Evenly round, there and back: a plain projection smears at the sides.)
      uv.push(c + (Math.abs(1 - (i / sides) * 2) * 2 - 1) * w * 0.43, 0.004 + 0.992 * t);
      col.push(1.35, 1.35, 1.35);
    }
    if (k) for (let i = 0; i < sides; i++) {
      const b = k * (sides + 1) + i, u = b - sides - 1;
      idx.push(u, u + 1, b, u + 1, b + 1, b);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** The staff laid down at their right side (person space: x to their left, z ahead). */
export const STAFF_LAID = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(Math.PI / 2, 0, 0.12)).setPosition(-0.52, 0.035, 0.12);
/** How long the staff takes from the hand to the ground, and back (s). */
export const STAFF_LAY_S = 0.55;

// ---------------------------------------------------------------- the camp's shapes

const rand = (n: number): number => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
type Shade = (x: number, y: number, z: number, k: number) => readonly [number, number, number];
/** One piece, coloured by `shade`, in the form all are merged in. */
function piece(g: THREE.BufferGeometry, shade: Shade): THREE.BufferGeometry {
  const x = g.index ? g.toNonIndexed() : g, P = x.attributes.position, c = new Float32Array(P.count * 3);
  for (let k = 0; k < P.count; k++) c.set(shade(P.getX(k), P.getY(k), P.getZ(k), k), k * 3);
  x.setAttribute('color', new THREE.BufferAttribute(c, 3));
  for (const n of Object.keys(x.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(n)) x.deleteAttribute(n);
  return x;
}
const merged = (list: THREE.BufferGeometry[]): THREE.BufferGeometry => { const g = mergeGeometries(list)!; for (const x of list) x.dispose(); return g; };
const stick = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, sides = 7): THREE.BufferGeometry => {
  const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r1, r0, d.length(), sides, 1);
  return g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
};
const v3 = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** The hearth: a ring of smoke-blackened stones round ash and a few crossed branches. */
export function hearthGeometry(): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2 + rand(k) * 0.2, s = 0.085 + 0.045 * rand(k + 20), g = new THREE.IcosahedronGeometry(s, 1), P = g.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const f = 0.86 + 0.3 * rand(Math.round(P.getX(i) * 900) + Math.round(P.getY(i) * 900) * 7 + Math.round(P.getZ(i) * 900) * 13 + k);
      P.setXYZ(i, P.getX(i) * f * 1.15, P.getY(i) * f * 0.75, P.getZ(i) * f);
    }
    g.computeVertexNormals();
    g.rotateY(a * 3).translate(Math.cos(a) * 0.37, s * 0.4, Math.sin(a) * 0.37);
    out.push(piece(g, (x, y, z) => { const inner = Math.max(0, Math.min(1, (0.42 - Math.hypot(x, z)) / 0.14)), l = (0.2 + 0.08 * rand(k + 40)) * (1 - 0.75 * inner) * (0.8 + y * 1.6); return [l * 1.02, l, l * 0.95]; }));
  }
  out.push(piece(new THREE.CircleGeometry(0.36, 14).rotateX(-Math.PI / 2).translate(0, 0.022, 0), (x, _y, z) => { const l = 0.03 + 0.1 * Math.hypot(x, z) / 0.36; return [l, l * 0.97, l * 0.93]; }));
  for (let k = 0; k < 6; k++) {
    const a = k * 1.05 + 0.3 * rand(k + 5), l = 0.34 + 0.12 * rand(k + 9), far = v3(Math.cos(a) * l, 0.05, Math.sin(a) * l), end = v3(-Math.cos(a) * 0.07, 0.15 + 0.05 * rand(k), -Math.sin(a) * 0.07);
    out.push(piece(stick(far, end, 0.026, 0.019), (x, _y, z) => { const burnt = Math.max(0, 1 - Math.hypot(x, z) / 0.26), b = 0.13 * (1 - 0.88 * burnt); return [b * 1.15, b * 0.92, b * 0.72]; }));
  }
  return merged(out);
}
/** A sleeping fur laid out on the ground, rolled up at the head (its length along z). */
export function bedGeometry(): THREE.BufferGeometry {
  const pad = new THREE.BoxGeometry(0.74, 0.085, 1.72, 10, 1, 18), P = pad.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), z = P.getZ(i), ex = Math.abs(x) / 0.37, ez = Math.abs(z) / 0.86, rag = 0.035 * (rand(Math.round(z * 40) + (x > 0 ? 7 : 3)) - 0.5) * ex;
    const edge = Math.max(ex ** 6, ez ** 10), up = P.getY(i) > 0;
    P.setXYZ(i, x + Math.sign(x) * rag * 2 * ex, up ? 0.075 * (1 - 0.8 * edge) + 0.016 * Math.sin(x * 13 + z * 4) * Math.sin(z * 7) : -0.03, z + 0.05 * Math.sin(x * 8) * ez);
  }
  pad.computeVertexNormals();
  const UV = pad.attributes.uv; for (let i = 0; i < P.count; i++) UV.setXY(i, P.getX(i) * 0.75, P.getZ(i) * 0.75);
  const roll = new THREE.CylinderGeometry(0.125, 0.125, 0.8, 14, 5).rotateZ(Math.PI / 2), Q = roll.attributes.position;
  for (let i = 0; i < Q.count; i++) { const f = 1 + 0.12 * Math.sin(Q.getX(i) * 14) * Math.sin(Q.getX(i) * 5 + 1); Q.setXYZ(i, Q.getX(i), 0.12 + Q.getY(i) * f, 0.72 + Q.getZ(i) * f); }
  return merged([piece(pad, (_x, y) => { const l = 0.55 + 4 * Math.max(0, y); return [l, l, l]; }), piece(roll, (_x, y) => { const l = 0.62 + 1.2 * y; return [l * 0.92, l * 0.92, l * 0.92]; })]);
}
/** A low windbreak: a patched hide tied to four poles, bent round, open towards +z. */
export function breakGeometry(): THREE.BufferGeometry {
  const NX = 24, NY = 7, half = 1.25, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const at = (s: number, h: number): THREE.Vector3 => { const a = s * 0.85; return v3(Math.sin(a) * half * 1.25, h, -Math.cos(a) * half * 0.75 + 0.6 + h * 0.24); };
  for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
    const s = (i / NX) * 2 - 1, t = j / NY, tie = Math.abs(Math.sin(((s + 1) / 2) * 3 * Math.PI)), top = 1.02 - 0.09 * tie, foot = 0.05 + 0.07 * rand(i + 3), p = at(s, foot + (top - foot) * t);
    p.z -= 0.09 * tie * Math.sin(t * Math.PI); // (the wind in it)
    pos.push(p.x, p.y, p.z); uv.push(s * 1.2, t * 0.75);
    if (i < NX && j < NY) { const b = j * (NX + 1) + i; idx.push(b, b + 1, b + NX + 1, b + 1, b + NX + 2, b + NX + 1); }
  }
  const hide = new THREE.BufferGeometry();
  hide.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); hide.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); hide.setIndex(idx); hide.computeVertexNormals();
  // (Patches of different hides, their seams dark.)
  const out = [piece(hide, (x, y) => { const s = x / 0.52 + 0.12 * Math.sin(y * 5), k = Math.floor(s), seam = Math.min(1, Math.min(s - k, 1 - s + k) * 12), l = (0.42 + 0.3 * rand(k + 11)) * (0.45 + 0.55 * seam) * (0.75 + 0.3 * y); return [l * 0.74, l * 0.79, l * 0.82]; })];
  for (let k = 0; k < 4; k++) {
    const s = (k / 3) * 2 - 1, a = at(s, -0.1), b = at(s, 1.12 + 0.14 * rand(k));
    a.z -= 0.03; b.z -= 0.03;
    const g = stick(a, b, 0.024, 0.017), U = g.attributes.uv; for (let i = 0; i < U.count; i++) U.setXY(i, 0.4 + U.getX(i) * 0.05, 0.4 + U.getY(i) * 0.05);
    out.push(piece(g, () => [0.34, 0.28, 0.22]));
  }
  return merged(out);
}
/** What they carry: a bundle bound with cords, and a gourd beside it. */
export function bundleGeometry(): THREE.BufferGeometry {
  const sack = new THREE.SphereGeometry(0.24, 16, 11), P = sack.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), a = Math.atan2(z, x), pinch = 1 - 0.13 * Math.exp(-((y / 0.035) ** 2)) - 0.12 * Math.exp(-((x / 0.04) ** 2)), f = pinch * (1 + 0.05 * Math.sin(a * 5 + y * 9));
    P.setXYZ(i, x * f * 1.2, Math.max(-0.01, 0.17 + y * f * 0.86), z * f);
  }
  sack.computeVertexNormals();
  const gourd = new THREE.LatheGeometry([[0.001, 0], [0.06, 0.006], [0.088, 0.05], [0.082, 0.1], [0.045, 0.145], [0.03, 0.18], [0.034, 0.205], [0.001, 0.215]].map(([x, y]) => new THREE.Vector2(x, y)), 12).translate(0.37, 0, 0.09);
  const U = gourd.attributes.uv; for (let i = 0; i < U.count; i++) U.setXY(i, 0.3, 0.3);
  return merged([piece(sack, (x, y) => { const cord = Math.max(Math.exp(-(((y - 0.17) / 0.022) ** 2)), Math.exp(-((x / 0.026) ** 2))), l = (0.5 + 0.7 * y) * (1 - 0.68 * cord); return [l * 1.03, l, l * 0.94]; }), piece(gourd, (_x, y) => { const l = y > 0.18 ? 0.2 : 0.62; return [l * 1.12, l * 0.92, l * 0.66]; })]);
}

// ---------------------------------------------------------------- the camps

/** The rules' bands, as far as a camp needs them (src/sim/wild.ts). */
export interface CampBand { readonly id: number; readonly ids: readonly number[]; readonly camp: readonly number[]; readonly state: number }
interface Camp { key: string; dir: THREE.Vector3; seed: number; point: number; k: number; lives: boolean; seen: boolean; smokes: boolean; smoke: number; burns: boolean; fire: THREE.Vector3; items: [string, THREE.Matrix4][] }
const CAMPS = 40, REST = 0, PUFFS = 34, SMOKE_TALL = 17;
/** A camp is laid out in this long (s), and packed up in this long. */
const GROW_S = 2.2, PACK_S = 1.3;
/** Nobody of the band may be this near the fire's middle (m). */
const FIRE_CLEAR = 0.85;
/** Nothing is set down on ground steeper than this (the cosine of its slope): about 27 degrees. */
const LEVEL = 0.89;

export interface CampSource {
  bands(): readonly CampBand[];
  /** Where a band's people are (any length: directions from the planet's middle). */
  people(b: CampBand): readonly (readonly number[])[];
  ground(x: number, y: number, z: number): number;
  point(p: readonly number[]): number;
  sees(point: number): boolean;
  /** The bands whose smoke the player's Spiritcaller sees over land they do not see. */
  smoke(): readonly CampBand[];
}

export class NomadCamps {
  readonly group = new THREE.Group();
  /** This frame's fires, for the flames and their crackling. */
  readonly fires: CampfireSpot[] = [];
  private readonly camps = new Map<string, Camp>();
  private readonly turnQ = new THREE.Quaternion();
  private readonly mesh = new Map<string, THREE.InstancedMesh>();
  private readonly trail: { mesh: THREE.Mesh; geom: THREE.InstancedBufferGeometry; a: THREE.InstancedBufferAttribute };
  private readonly night = tsl.uniform(0);
  private readonly camRight = tsl.uniform(new THREE.Vector3(1, 0, 0));
  private readonly camUp = tsl.uniform(new THREE.Vector3(0, 1, 0));
  private frame = 0;
  private readonly m = new THREE.Matrix4();
  private readonly sm = new THREE.Matrix4();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(private readonly src: CampSource, fur: { c: THREE.Texture; n: THREE.Texture }) {
    this.group.name = 'nomad-camps';
    const plain = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
    const furry = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.97, side: THREE.DoubleSide, map: fur.c, normalMap: fur.n });
    plain.name = 'nomad-hearth'; furry.name = 'nomad-furs';
    for (const [name, g, mat, cap] of [['hearth', hearthGeometry(), plain, CAMPS], ['bed', bedGeometry(), furry, CAMPS * 2], ['break', breakGeometry(), furry, CAMPS], ['bundle', bundleGeometry(), furry, CAMPS]] as const) {
      const mesh = new THREE.InstancedMesh(g, mat, cap);
      mesh.name = `nomad-${name}`;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      // One, too small to see, so that its shader is ready with the rest (warmPipelines).
      mesh.setMatrixAt(0, this.m.makeScale(0, 0, 0));
      mesh.count = 1;
      this.mesh.set(name, mesh);
      this.group.add(mesh);
    }
    this.trail = this.makeTrail();
    this.group.add(this.trail.mesh);
  }

  /** The smoke: soft puffs one over the other in a thin line, climbing slowly, bending with the wind and thinning out. */
  private makeTrail(): { mesh: THREE.Mesh; geom: THREE.InstancedBufferGeometry; a: THREE.InstancedBufferAttribute } {
    const { attribute, cameraPosition, float, fract, length, mix, normalize, dot, sin, smoothstep, varying, vec2, vec3, positionWorld } = tsl as any;
    const geom = new THREE.InstancedBufferGeometry(), corner = new Float32Array(PUFFS * 12), idx: number[] = [];
    for (let q = 0; q < PUFFS; q++) {
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([x, y], k) => corner.set([x, y, q], (q * 4 + k) * 3));
      idx.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3);
    }
    geom.setAttribute('position', new THREE.BufferAttribute(corner, 3));
    geom.setIndex(idx);
    // Where it rises from, and how strong it is with the camp's own number: whole hundredths, and the rest.
    const a = new THREE.InstancedBufferAttribute(new Float32Array(CAMPS * 4), 4);
    geom.setAttribute('cT', a);
    geom.instanceCount = 0;
    const cT = attribute('cT', 'vec4'), c = attribute('position', 'vec3'), base: N = cT.xyz, up: N = normalize(base), k = tsl.floor(cT.w).div(100), seed = fract(cT.w);
    const age: N = fract(c.z.div(PUFFS).add((seaTime as N).mul(1 / 15)).add(seed)), t: N = (seaTime as N);
    const flat: N = (uWind as N).sub(up.mul(dot(up, uWind)));
    const wind: N = normalize(flat.add(vec3(1e-4, 0, 0))), side: N = (tsl as any).cross(up, wind);
    // (No two puffs alike, so its edge is torn and not a row of beads.)
    const h1: N = fract(sin(c.z.mul(12.9898).add(seed.mul(78.2))).mul(43758.5)), h2: N = fract(h1.mul(91.7));
    const wave = sin(age.mul(7).sub(t.mul(0.55)).add(seed.mul(40))).mul(age).mul(0.55).add(sin(age.mul(15).sub(t.mul(0.9)).add(seed.mul(90))).mul(age).mul(0.2));
    const p: N = base.add(up.mul(age.mul(SMOKE_TALL).add(0.45))).add(wind.mul(age.mul(age).mul(6.5))).add(side.mul(wave.add(h1.sub(0.5).mul(age.mul(1.1).add(0.06)))));
    // (Broader from far off, so the thin line still shows there.)
    const far = length(base.sub(cameraPosition)).div(70).clamp(1, 3);
    const size: N = mix(float(0.24), float(0.62), age).mul(far).mul(h2.mul(0.7).add(0.65));
    const right: N = this.camRight, top: N = this.camUp;
    // (Taller than wide: the puffs run into one another.)
    const world: N = p.add(right.mul(c.x.mul(size))).add(top.mul(c.y.mul(size.mul(2))));
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    mat.name = 'nomad-smoke';
    mat.fog = false;
    mat.positionNode = world;
    const vC = varying(c.xy, 'vTrailC'), vA = varying(vec2(age, k), 'vTrailA');
    const soft = smoothstep(1, 0, length(vC)).pow(1.4), thin = smoothstep(0, 0.05, vA.x).mul(float(1).sub(vA.x).pow(1.25));
    // Pale ash by day, a cool grey at night.
    mat.colorNode = throughFog(mix(vec3(0.5, 0.5, 0.49), vec3(0.05, 0.062, 0.085), this.night), positionWorld, varying(length(base), 'vTrailR'));
    const covers = soft.mul(thin).mul(vA.y).mul(0.32);
    mat.opacityNode = covers;
    mat.mrtNode = smokeMask(covers);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.name = 'nomad-smoke';
    mesh.frustumCulled = false;
    mesh.layers.set(CUTOUT_LAYER);
    mesh.renderOrder = 4;
    return { mesh, geom, a };
  }

  /** A place beside the camp's middle: metres to one side and ahead, turned by `turn`, standing on the ground there. */
  private place(dir: THREE.Vector3, x: number, z: number, turn: number, sink = 0.02): THREE.Matrix4 {
    const q = new THREE.Quaternion().setFromUnitVectors(this.up, dir), d = dir.clone().multiplyScalar(R).add(v3(x, 0, z).applyQuaternion(q)).normalize();
    const h = (e: THREE.Vector3): THREE.Vector3 => e.multiplyScalar(R + this.src.ground(e.x, e.y, e.z)), at = h(d.clone());
    // It lies along the slope under it.
    const s = 0.45, ex = h(d.clone().multiplyScalar(R).add(v3(s, 0, 0).applyQuaternion(q)).normalize()).sub(at), ez = h(d.clone().multiplyScalar(R).add(v3(0, 0, s).applyQuaternion(q)).normalize()).sub(at);
    const n = ez.cross(ex).normalize(), Q = new THREE.Quaternion().setFromUnitVectors(d, n).multiply(q.setFromUnitVectors(this.up, d)).multiply(new THREE.Quaternion().setFromAxisAngle(this.up, turn));
    return new THREE.Matrix4().compose(at.addScaledVector(n, -sink), Q, v3(1, 1, 1));
  }

  private lay(key: string, b: CampBand): Camp {
    const dir = v3(b.camp[0], b.camp[1], b.camp[2]).normalize(), seed = rand(b.id * 3.7 + b.camp[0] * 1e-4 + b.camp[2] * 3e-4), back = new THREE.Quaternion().setFromUnitVectors(this.up, dir).invert();
    // The fire in the middle, or, with someone there, at the nearest free spot.
    const who = this.src.people(b).map((p) => { const w = v3(p[0], p[1], p[2]).normalize().multiplyScalar(R).applyQuaternion(back); return [w.x, w.z] as const; });
    let fx = 0, fz = 0;
    const free = (x: number, z: number): boolean => who.every(([a, c]) => Math.hypot(a - x, c - z) > FIRE_CLEAR);
    // (On ground too steep for it there is no fire, and nothing is set down.)
    let burns = false;
    const level = (x: number, z: number): boolean => { const m = this.place(dir, x, z, 0).elements, up = v3(x, 0, z).applyQuaternion(this.turnQ.copy(back).invert()).addScaledVector(dir, R).normalize(); return m[4] * up.x + m[5] * up.y + m[6] * up.z > LEVEL; };
    search: for (const r of [0, 0.7, 1.1, 1.6, 2.2, 3]) for (let k = 0; k < (r ? 12 : 1); k++) {
      const a = (k / 12 + seed) * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (free(x, z) && level(x, z)) { fx = x; fz = z; burns = true; break search; }
    }
    const hearth = this.place(dir, fx, fz, seed * 6), items: [string, THREE.Matrix4][] = burns ? [['hearth', hearth]] : [];
    // The windbreak out behind them, a bed on each side of it, the bundle under its end. (A piece on top of someone stays packed.)
    const w = seed * Math.PI * 2, put = (name: string, a: number, r: number, turn: number, room: number): void => {
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (burns && who.every(([p, c]) => Math.hypot(p - x, c - z) > room) && level(x, z)) items.push([name, this.place(dir, x, z, turn)]);
    };
    const inward = (a: number): number => Math.atan2(-Math.cos(a), -Math.sin(a));
    put('break', w, 3.7, inward(w), 0.9);
    put('bundle', w + 0.33, 3.3, w * 3, 0.45);
    put('bed', w - 0.85, 3.3, inward(w - 0.85) + 0.25, 0.8);
    if (b.ids.length > 3) put('bed', w + 1.0, 3.4, inward(w + 1.0) - 0.4, 0.8);
    return { key, dir, seed, point: this.src.point(b.camp), k: 0, lives: true, seen: false, smokes: false, smoke: 0, burns, fire: new THREE.Vector3().setFromMatrixPosition(hearth), items };
  }

  /** Per frame: the camera, seconds since the last, and how dark it is (0..1). */
  update(camera: THREE.Camera, dt: number, night: number): void {
    this.night.value = night;
    const e = camera.matrixWorld.elements;
    this.camRight.value.set(e[0], e[1], e[2]).normalize();
    this.camUp.value.set(e[4], e[5], e[6]).normalize();
    const look = this.frame++ % 10 === 0;
    if (look) {
      for (const c of this.camps.values()) c.lives = c.smokes = false;
      for (const b of this.src.bands()) {
        if (b.state !== REST || !b.ids.length) continue;
        const key = `${b.id}:${b.camp[0]},${b.camp[1]},${b.camp[2]}`;
        let c = this.camps.get(key);
        if (!c) {
          if (this.camps.size >= CAMPS) continue;
          this.camps.set(key, (c = this.lay(key, b)));
          // (Found as they are: a camp out of sight has long been there.)
          if (!this.src.sees(c.point)) c.k = 1;
        }
        c.lives = true;
      }
      const far = new Set(this.src.smoke().map((b) => b.id));
      for (const c of this.camps.values()) {
        c.seen = this.src.sees(c.point);
        c.smokes = c.lives && c.burns && (c.seen || far.has(Number(c.key.slice(0, c.key.indexOf(':')))));
      }
    }
    this.fires.length = 0;
    const n = new Map<string, number>(), T = this.trail.a.array as Float32Array;
    let t = 0;
    for (const [key, c] of this.camps) {
      c.k = Math.min(1, Math.max(0, c.k + (c.lives ? dt / GROW_S : -dt / PACK_S)));
      // (The smoke hangs a while over a camp that is gone.)
      c.smoke = Math.min(1, Math.max(0, c.smoke + (c.smokes ? dt / 4 : -dt / 5)));
      if (!c.lives && c.k <= 0 && c.smoke <= 0) { this.camps.delete(key); continue; }
      if (c.smoke > 0 && t < CAMPS) {
        T.set([c.fire.x, c.fire.y, c.fire.z, Math.round(c.smoke * 100) + c.seed * 0.99], t * 4);
        t++;
      }
      if (!c.seen || c.k <= 0) continue;
      const burn = Math.max(0, c.k * 1.4 - 0.4);
      if (c.burns && burn > 0.02) this.fires.push({ x: c.fire.x, y: c.fire.y, z: c.fire.z, fuel: 0.5 * burn, seed: c.seed, ownSmoke: true });
      c.items.forEach(([name, m], i) => {
        const mesh = this.mesh.get(name)!, at = n.get(name) ?? 0;
        if (at >= mesh.instanceMatrix.count) return;
        // One thing after the other is set down.
        const s = Math.min(1, Math.max(0, c.k * (1 + 0.2 * c.items.length) - 0.2 * i)), g = s * s * (3 - 2 * s);
        if (g <= 0) return;
        mesh.setMatrixAt(at, g >= 1 ? m : this.m.copy(m).multiply(this.sm.makeScale(g, g, g)));
        n.set(name, at + 1);
      });
    }
    for (const [name, mesh] of this.mesh) {
      const was = mesh.count;
      mesh.count = n.get(name) ?? 0;
      if (mesh.count || was) mesh.instanceMatrix.needsUpdate = true;
    }
    this.trail.geom.instanceCount = t;
    this.trail.mesh.visible = t > 0;
    if (t) this.trail.a.needsUpdate = true;
  }

  /** The small fires' light on the ground and the people round them. */
  lights(out: FireSource[]): void {
    for (const f of this.fires) {
      const k = 1 + 0.45 / Math.hypot(f.x, f.y, f.z), l = f.fuel * 1.5;
      out.push({ x: f.x * k, y: f.y * k, z: f.z * k, r: 13 * l, g: 5 * l, b: 1.3 * l, range: 6.5, flicker: 1, seed: f.seed });
    }
  }
}
