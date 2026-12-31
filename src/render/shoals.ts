/**
 * Step 270 (Elliott's choice): the fish of a fishing ground: shoals going round in the clear shallows off its beach, now and
 * then one leaping out with a ring and a spray, gulls circling over them. Look only: nobody can take one out. Drawn where
 * the player has been (it tells nothing new: the badge stands there too).
 */
import * as THREE from 'three/webgpu';
import { abs, attribute, instanceIndex, normalize, positionGeometry, positionLocal, sin, varying } from 'three/tsl';
import type { Food, Grove } from '../sim/food';
import { FISHING } from '../sim/web';
import type { SourceFrame } from './sourceFrame';
import { seaTime as sea } from './sea';
import { R } from './terrainMath';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
const seaTime = sea as N;
type P2 = readonly [number, number];
const hash = (x: number): number => { const s = Math.sin(x * 12.9898 + 4.1414) * 43758.5453; return s - Math.floor(s); };

/** The shoals: middle (m across, m ahead of the source: its water lies at -z), how wide, how many, which fish, which way round. */
const SHOALS: readonly { at: P2; r: number; n: number; red: boolean; way: 1 | -1 }[] = [
  { at: [-8.5, -19.5], r: 2.4, n: 15, red: false, way: 1 }, { at: [6.5, -19], r: 2.1, n: 13, red: true, way: -1 }, { at: [-4.5, -24], r: 2.6, n: 15, red: true, way: 1 },
  { at: [10.5, -23.5], r: 2.5, n: 14, red: false, way: 1 }, { at: [1, -27.5], r: 2.8, n: 16, red: false, way: -1 },
];
/** Where one leaps, and how long it is till the next there (s). */
const LEAPS: readonly { at: P2; every: number; red: boolean }[] = [
  { at: [-10, -20.5], every: 4.1, red: false }, { at: [-6, -25], every: 5.3, red: true }, { at: [5.5, -20.5], every: 3.7, red: true }, { at: [9, -25], every: 4.7, red: false },
  { at: [-1.5, -28.5], every: 5.9, red: false }, { at: [12.5, -21.5], every: 6.3, red: true }, { at: [2, -26], every: 4.4, red: false },
];
export const LEAP = { s: 0.95, up: 1.05, far: 1.9, rings: 1.5 } as const;

/** One leap, `t` s after it broke the water: how high (m), how far along (-0.5 .. 0.5 of LEAP.far), its pitch; null once it is under. Pure. */
export function leapAt(t: number): { up: number; along: number; pitch: number } | null {
  if (t < 0 || t > LEAP.s) return null;
  const k = t / LEAP.s;
  return { up: 4 * LEAP.up * k * (1 - k), along: k - 0.5, pitch: -1.05 + 2.1 * k };
}

/** A fish 1 m long, nose to +z, its back up. */
export function fishShape(red: boolean): THREE.BufferGeometry {
  const [B, W, I] = (red ? [0x7a3a2c, 0xf0c9a8, 0xd8653a] : [0x2f4a55, 0xdfe6e4, 0x9fb4b8]).map((h) => new THREE.Color(h)), dark = B.clone().multiplyScalar(0.7);
  const pos: number[] = [], col: number[] = [], idx: number[] = [], n = 9, m = 8;
  for (let k = 0; k <= n; k++) {
    const t = k / n, r = 0.02 + 0.13 * Math.sin(Math.PI * Math.min(1, t * 0.94 + 0.04)) ** 0.8;
    for (let j = 0; j < m; j++) {
      const a = (j / m) * Math.PI * 2, y = Math.sin(a), c = y > 0.35 ? B : y > -0.3 ? I : W;
      pos.push(Math.cos(a) * r * 0.62, y * r, -0.42 + 0.92 * t);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let k = 0; k < n; k++) for (let j = 0; j < m; j++) { const a = k * m + j, b = k * m + ((j + 1) % m); idx.push(a, a + m, b, b, a + m, b + m); }
  const fin = (q: readonly (readonly [number, number, number])[]): void => {
    const s = pos.length / 3;
    for (const p of q) { pos.push(...p); col.push(dark.r, dark.g, dark.b); }
    for (let k = 1; k < q.length - 1; k++) idx.push(s, s + k, s + k + 1);
  };
  fin([[0, 0, -0.38], [0, 0.17, -0.62], [0, 0, -0.52], [0, -0.17, -0.62]]);
  fin([[0, 0.12, 0.16], [0, 0.24, 0], [0, 0.1, -0.1]]);
  for (const s of [-1, 1]) fin([[0.06 * s, -0.03, 0.24], [0.2 * s, -0.09, 0.1], [0.07 * s, -0.05, 0.12]]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A gull as seen from below and afar: a slim body and long bent wings with dark tips, nose to +z. */
function gullShape(): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], tri = (a: number[], b: number[], c: number[], g: number): void => { pos.push(...a, ...b, ...c); for (let k = 0; k < 3; k++) col.push(g, g, g); };
  for (const s of [-1, 1]) {
    tri([0, 0, 0.13], [0.34 * s, 0.09, 0.1], [0, 0, -0.08], 0.85); tri([0.34 * s, 0.09, 0.1], [0.3 * s, 0.08, -0.05], [0, 0, -0.08], 0.75);
    tri([0.34 * s, 0.09, 0.1], [0.62 * s, 0.05, -0.02], [0.3 * s, 0.08, -0.05], 0.8); tri([0.62 * s, 0.05, -0.02], [0.8 * s, 0.02, -0.16], [0.3 * s, 0.08, -0.05], 0.06);
    tri([0, 0.03, 0.3], [0.055 * s, 0, 0.05], [0, 0.02, -0.3], 0.9); tri([0, -0.05, 0.02], [0.055 * s, 0, 0.05], [0, 0.02, -0.3], 0.9); tri([0, 0.03, 0.3], [0.055 * s, 0, 0.05], [0, -0.05, 0.02], 0.9);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** Further from the camera than this (m) they are not drawn; places at most drawn at once. */
const REACH = 150, SITES = 4, DROPS = 9, GULLS = 5;
const PER = SHOALS.reduce((n, s) => n + (s.red ? 0 : s.n), 0) + LEAPS.length, RED_PER = SHOALS.reduce((n, s) => n + (s.red ? s.n : 0), 0) + LEAPS.length;

export class ShoalView {
  readonly group = new THREE.Group();
  private readonly fish: THREE.InstancedMesh[];
  private readonly rings: THREE.InstancedMesh;
  private readonly fade: THREE.InstancedBufferAttribute;
  private readonly drops: THREE.InstancedMesh;
  private readonly gulls: THREE.InstancedMesh;
  private readonly frames = new Map<number, SourceFrame>();
  private readonly at = new THREE.Vector3();
  private readonly f = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  /** Which way each fish's own x points, for the beat of its tail. */
  private readonly sides: THREE.InstancedBufferAttribute[];
  private readonly m = new THREE.Matrix4();
  private readonly t = new THREE.Matrix4();
  private readonly near: { g: Grove; d: number }[] = [];

  constructor(private readonly food: Food, private readonly ground: (x: number, y: number, z: number) => number, private readonly frame: (g: Grove) => SourceFrame, private readonly known: (point: number) => boolean) {
    this.group.name = 'shoals';
    const skin = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.35, metalness: 0, side: THREE.DoubleSide });
    skin.name = 'shoal-fish';
    // The tail beats: a wave running back along the body.
    // (positionLocal has the fish's own place in it already, positionGeometry is the bare shape: `side` is its own x.)
    const P: N = positionGeometry, back: N = P.z.sub(0.45).mul(-1).clamp(0, 1.1);
    skin.positionNode = positionLocal.add((attribute('side', 'vec3') as N).mul((sin as N)(seaTime.mul(9).add((instanceIndex as N).toFloat().mul(1.7)).add(P.z.mul(4))).mul(back.mul(back)).mul(0.13)));
    const make = (g: THREE.BufferGeometry, mat: THREE.Material, n: number, name: string, order = 0): THREE.InstancedMesh => {
      const o = new THREE.InstancedMesh(g, mat, n);
      o.name = name;
      o.count = 0;
      o.frustumCulled = false;
      o.renderOrder = order;
      this.group.add(o);
      return o;
    };
    // (After the water, so that those under its surface show.)
    this.fish = [make(fishShape(false), skin, PER * SITES, 'shoal-silver', 3), make(fishShape(true), skin, RED_PER * SITES, 'shoal-red', 3)];
    this.sides = this.fish.map((o) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(o.instanceMatrix.count * 3), 3); o.geometry.setAttribute('side', a); return a; });
    const ring = new THREE.RingGeometry(0.82, 1, 28).rotateX(-Math.PI / 2);
    this.fade = new THREE.InstancedBufferAttribute(new Float32Array(LEAPS.length * SITES * 2), 1);
    ring.setAttribute('fade', this.fade);
    const foam = new THREE.MeshBasicNodeMaterial({ color: 0xeef7f7, transparent: true, depthWrite: false });
    foam.name = 'shoal-rings';
    foam.opacityNode = varying(attribute('fade', 'float')) as N;
    this.rings = make(ring, foam, LEAPS.length * SITES * 2, 'shoal-rings', 4);
    const wet = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.2, metalness: 0 });
    wet.name = 'shoal-drops';
    this.drops = make(new THREE.IcosahedronGeometry(0.05, 0), wet, LEAPS.length * SITES * DROPS, 'shoal-drops', 4);
    const down = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, side: THREE.DoubleSide }), G: N = positionGeometry;
    down.name = 'shoal-gulls';
    down.positionNode = positionLocal.add((normalize(positionLocal) as N).mul((abs as N)(G.x).mul(sin(seaTime.mul(5).add((instanceIndex as N).toFloat().mul(2.3)))).mul(0.45)));
    this.gulls = make(gullShape(), down, GULLS * SITES, 'shoal-gulls');
  }

  /** Stands something at a place of the frame: `up` m over the sea, its nose along (hx, hz). */
  private place(F: SourceFrame, x: number, z: number, hx: number, hz: number, up: number, k: number, pitch = 0): THREE.Matrix4 {
    const at = F.dir(x, z, this.at), f = this.f.copy(F.x).multiplyScalar(hx).addScaledVector(F.z, hz);
    f.addScaledVector(at, -f.dot(at)).normalize();
    this.s.crossVectors(at, f);
    this.m.makeBasis(this.s, at, f);
    if (pitch) this.m.multiply(this.t.makeRotationX(pitch));
    return this.m.scale(this.s.setScalar(k)).setPosition(at.multiplyScalar(R + up));
  }

  /** Per frame: `now` in seconds. */
  update(camera: THREE.Vector3, now: number): void {
    const near = this.near;
    near.length = 0;
    for (const g of this.food.groves) {
      if (g.kind !== FISHING || !this.known(g.point)) continue;
      const d = this.at.set(g.p[0], g.p[1], g.p[2]).normalize().multiplyScalar(R).distanceTo(camera);
      if (d < REACH) near.push({ g, d });
    }
    near.sort((a, b) => a.d - b.d);
    let nr = 0, nd = 0, ng = 0;
    const n = [0, 0], put = (red: boolean, m: THREE.Matrix4): void => { const k = red ? 1 : 0; this.sides[k].setXYZ(n[k], m.elements[0], m.elements[1], m.elements[2]); this.fish[k].setMatrixAt(n[k]++, m); };
    for (const { g } of near.slice(0, SITES)) {
      let F = this.frames.get(g.id);
      if (!F) this.frames.set(g.id, (F = this.frame(g)));
      SHOALS.forEach((S, q) => {
        for (let k = 0; k < S.n; k++) {
          // (Round and round, each on its own ring at about the same pace, never quite even.)
          const j = q * 40 + k + g.id * 7, r = S.r * (0.35 + 0.75 * Math.sqrt(hash(j))), pace = (0.42 / r) * (0.85 + 0.3 * hash(j * 2.3));
          const a = hash(j * 3.1) * 6.283 + S.way * (now * pace + 0.25 * Math.sin(now * 0.5 + j)), x = S.at[0] + Math.cos(a) * r * 1.35, z = S.at[1] + Math.sin(a) * r;
          const d = F!.dir(x, z, this.at);
          if (this.ground(d.x, d.y, d.z) > -0.2) continue;
          put(S.red, this.place(F!, x, z, -Math.sin(a) * 1.35 * S.way, Math.cos(a) * S.way, -0.05 - 0.05 * hash(j * 5), 0.85 + 0.45 * hash(j * 1.7)));
        }
      });
      LEAPS.forEach((L, k) => {
        const t0 = now + hash(k + g.id * 3) * L.every, turn = Math.floor(t0 / L.every), t = t0 - turn * L.every, j = turn * 13 + k * 5 + g.id;
        if (t > LEAP.s + LEAP.rings) return;
        const x = L.at[0] + 2.4 * (hash(j) - 0.5), z = L.at[1] + 2.4 * (hash(j * 2) - 0.5), a = hash(j * 3) * 6.283, hx = Math.sin(a), hz = Math.cos(a);
        const d = F!.dir(x, z, this.at);
        if (this.ground(d.x, d.y, d.z) > -0.2) return;
        const l = leapAt(t);
        if (l) put(L.red, this.place(F!, x + hx * l.along * LEAP.far, z + hz * l.along * LEAP.far, hx, hz, l.up, 1.35, l.pitch));
        // Where it came out and where it went in: a ring running out, and drops.
        for (const [side, since] of [[-0.5, t], [0.5, t - LEAP.s]] as const) {
          if (since < 0 || since > LEAP.rings) continue;
          const sx = x + hx * side * LEAP.far, sz = z + hz * side * LEAP.far, w = since / LEAP.rings;
          this.fade.setX(nr, 0.8 * (1 - w) ** 1.5);
          this.rings.setMatrixAt(nr++, this.place(F!, sx, sz, hx, hz, 0.05, 0.25 + 1.3 * Math.sqrt(w)));
          if (since < 0.6 && nd + DROPS <= this.drops.instanceMatrix.count)
            for (let q = 0; q < DROPS; q++) {
              const b = q * 0.7 + hash(j + q) * 0.5, v = 0.5 + hash(j * 2 + q), up = (1.6 + 1.6 * hash(j + q * 3)) * since - 4.9 * since * since;
              if (up > 0) this.drops.setMatrixAt(nd++, this.place(F!, sx + Math.sin(b) * v * since, sz + Math.cos(b) * v * since, 1, 0, up, 0.5 + hash(q + j)));
            }
        }
      });
      for (let k = 0; k < GULLS; k++) {
        const w = (0.16 + 0.05 * hash(k)) * (k % 2 ? 1 : -1), a = now * w + k * 1.9 + g.id, r = 6 + 5 * hash(k * 3);
        this.gulls.setMatrixAt(ng++, this.place(F, Math.cos(a) * r, -18 + Math.sin(a) * r * 0.7, -Math.sin(a) * Math.sign(w), Math.cos(a) * Math.sign(w), 6 + 3 * hash(k * 7) + 0.6 * Math.sin(now * 0.4 + k), 1.5));
      }
    }
    for (const [o, c] of [[this.fish[0], n[0]], [this.fish[1], n[1]], [this.rings, nr], [this.drops, nd], [this.gulls, ng]] as const) {
      o.count = c;
      o.visible = c > 0;
      if (c) o.instanceMatrix.needsUpdate = true;
    }
    if (nr) this.fade.needsUpdate = true;
    n.forEach((c, k) => { if (c) this.sides[k].needsUpdate = true; });
  }
}
