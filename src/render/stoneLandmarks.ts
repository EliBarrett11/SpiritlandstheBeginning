import * as THREE from 'three/webgpu';
import { KeptTextureLoader } from './keptTexture';
import { attribute, float, mix, mx_noise_float, normalWorld, positionWorld, smoothstep, texture, triplanarTexture, vec3 } from 'three/tsl';
import { R } from './terrainMath';
import { KIND_CARVED, KIND_PERCH, KIND_STACK, type BoulderList } from '../sim/boulders';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
type V = THREE.Vector3;

/** Metres of rock one tile of the granite texture covers on the landmarks. */
const TILE_M = 2.6;

/**
 * Step 97: Stonecrown's landmarks drawn (render only; the rules place them: src/sim/boulders.ts KIND_STACK /
 * KIND_CARVED / KIND_PERCH, src/sim/highlands.ts STONE_MARKS). Eagle's Perch itself is ground.
 *  - Rock stacks: four to seven weathered slabs and boulders balanced one on the other, a big one often sitting on a
 *    smaller.
 *  - Wind-carved boulders: a heavy, grooved cap on a waist worn thin by blown sand, or a fin of rock worn right
 *    through into a window.
 *  - The Perch's fang: a leaning tooth of granite on the pinnacle's top, carrying an eagles' nest of heaped branches.
 * Two static meshes, built once.
 */
export class StoneLandmarksView {
  readonly group = new THREE.Group();

  constructor(list: BoulderList, ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'stone-landmarks';
    const rock = new Mass(), sticks = new Mass();
    for (let k = 0; k < list.count; k++) {
      const kind = list.kind[k];
      if (kind !== KIND_STACK && kind !== KIND_CARVED && kind !== KIND_PERCH) continue;
      const up = new THREE.Vector3(list.pos[k * 3], list.pos[k * 3 + 1], list.pos[k * 3 + 2]).normalize();
      const e1 = new THREE.Vector3(0, 0, 1).cross(up);
      if (e1.lengthSq() < 1e-6) e1.set(1, 0, 0).cross(up);
      e1.normalize();
      const e2 = new THREE.Vector3().crossVectors(up, e1);
      const yaw = (list.yaw[k] / 256) * Math.PI * 2;
      const x = e1.clone().multiplyScalar(Math.cos(yaw)).addScaledVector(e2, Math.sin(yaw));
      const z = new THREE.Vector3().crossVectors(x, up);
      const f: Frame = { o: up.clone().multiplyScalar(R + ground(up.x, up.y, up.z)), x, y: up, z };
      const rad = list.diamCm[k] / 200, tall = list.liftCm[k] / 100;
      const rnd = mulberry(list.pos[k * 3] ^ (k * 7919));
      if (kind === KIND_STACK) stack(rock, f, rad, tall, rnd);
      else if (kind === KIND_CARVED) (rnd() < 0.45 ? windowRock : capRock)(rock, f, rad, tall, rnd);
      else {
        fang(rock, f, rad, tall, rnd);
        nest(sticks, f, tall, rnd);
      }
    }
    if (rock.pos.length) {
      const map = new KeptTextureLoader().load(`${import.meta.env.BASE_URL}textures/landmarks/granite.jpg`);
      map.colorSpace = THREE.SRGBColorSpace;
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.anisotropy = 4;
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
      // The ground's weathered granite (terrainMaterial.ts): darker in blotches, with crusts of lichen where it faces up.
      const stone: N = triplanarTexture(texture(map), null, null, float(1 / TILE_M), positionWorld, normalWorld).rgb;
      const blot: N = smoothstep(-0.35, 0.4, mx_noise_float(positionWorld.mul(0.9)));
      const facing: N = normalWorld.dot(positionWorld.normalize());
      const crust: N = smoothstep(0.12, 0.42, mx_noise_float(positionWorld.mul(3.7)).add(mx_noise_float(positionWorld.mul(11)).mul(0.4))).mul(smoothstep(0.05, 0.7, facing));
      const base: N = stone.mul(mix(vec3(0.27, 0.27, 0.265), vec3(0.46, 0.44, 0.41), blot)).mul(attribute('shade', 'float'));
      m.colorNode = mix(base, stone.mul(vec3(0.5, 0.47, 0.2)), crust.mul(0.6));
      m.name = 'stone-landmarks';
      this.add(rock, m, 'stone-landmarks');
    }
    if (sticks.pos.length) {
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
      m.colorNode = mix(vec3(0.085, 0.06, 0.042), vec3(0.24, 0.2, 0.155), attribute('shade', 'float'));
      m.name = 'eagle-nest';
      this.add(sticks, m, 'eagle-nest');
    }
  }

  private add(mass: Mass, m: THREE.Material, name: string): void {
    const mesh = new THREE.Mesh(mass.geometry(), m);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }
}

/** Where a landmark stands: its foot, and its own axes (y up). */
interface Frame { o: V; x: V; y: V; z: V }

/** Merged triangles with a brightness per vertex (dark in grooves and between stones). */
class Mass {
  pos: number[] = [];
  shade: number[] = [];
  idx: number[] = [];

  /** A closed or open sheet of rings: `at` gives the point (in the frame) and shade of ring a, side s. */
  rings(f: Frame, rows: number, sides: number, closed: boolean, at: (a: number, s: number, out: V) => number): void {
    const base = this.pos.length / 3, q = new THREE.Vector3(), w = new THREE.Vector3();
    for (let a = 0; a < rows; a++)
      for (let s = 0; s < sides; s++) {
        const shade = at(a, s, q);
        w.copy(f.o).addScaledVector(f.x, q.x).addScaledVector(f.y, q.y).addScaledVector(f.z, q.z);
        this.pos.push(w.x, w.y, w.z);
        this.shade.push(shade);
      }
    for (let a = 0; a < (closed ? rows : rows - 1); a++)
      for (let s = 0; s < sides; s++) {
        const b = (a + 1) % rows, t = (s + 1) % sides;
        const i0 = base + a * sides + s, i1 = base + a * sides + t, i2 = base + b * sides + s, i3 = base + b * sides + t;
        this.idx.push(i0, i2, i1, i1, i2, i3);
      }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('shade', new THREE.Float32BufferAttribute(this.shade, 1));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

/** Smooth lumpy noise, about -1..1. */
function lump(x: number, y: number, z: number, seed: number): number {
  return Math.sin(x * 1.7 + seed) * Math.sin(y * 1.9 + seed * 1.7) * 0.5 + Math.sin(y * 2.3 + z * 1.3 + seed * 0.6) * 0.3 + Math.sin(z * 3.1 - x * 2.2 + seed * 2.1) * 0.2;
}

/** One weathered block: an ellipsoid squared off a little, lumpy and chipped. */
function block(out: Mass, f: Frame, c: V, r: V, tilt: number, turn: number, seed: number): void {
  const ROWS = 15, SIDES = 22;
  const rot = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tilt * Math.cos(seed), turn, tilt * Math.sin(seed)));
  const sq = (v: number, e: number): number => Math.sign(v) * Math.pow(Math.abs(v), e);
  out.rings(f, ROWS, SIDES, false, (a, s, q) => {
    const th = (a / (ROWS - 1)) * Math.PI, ph = (s / SIDES) * Math.PI * 2;
    const sy = -Math.cos(th), sr = Math.sin(th);
    q.set(sq(Math.cos(ph), 0.72) * Math.pow(sr, 0.55), sq(sy, 0.62), sq(Math.sin(ph), 0.72) * Math.pow(sr, 0.55));
    const l = 1 + 0.13 * lump(q.x * 1.6, q.y * 2, q.z * 1.6, seed) + 0.045 * lump(q.x * 5, q.y * 6, q.z * 5, seed * 3);
    q.multiplyScalar(l).multiply(r).applyMatrix4(rot).add(c);
    // Dark underneath, where stone lies on stone.
    return 0.55 + 0.45 * Math.min(1, Math.max(0, (sy + 0.95) * 1.1));
  });
}

function stack(out: Mass, f: Frame, rad: number, tall: number, rnd: () => number): void {
  const n = 4 + Math.floor(rnd() * 3);
  // Slabs and boulders by turns, thinner towards the top; one of the lower ones may overhang the stone under it.
  const thick: number[] = [];
  for (let i = 0; i < n; i++) thick.push((0.45 + rnd() * 1.1) * (1.35 - (0.75 * i) / (n - 1)));
  const sum = thick.reduce((a, b) => a + b, 0);
  const wide = rnd() < 0.6 ? 1 + Math.floor(rnd() * (n - 3)) : -1;
  let y = -0.2, ox = 0, oz = 0;
  for (let i = 0; i < n; i++) {
    const h = (thick[i] / sum) * (tall + 0.2), t = i / (n - 1);
    const w = rad * (i === 0 ? 1.1 : i === wide ? 1.12 : (1 - 0.55 * t) * (0.72 + rnd() * 0.32));
    if (i > 0) { ox += (rnd() - 0.5) * w * 0.55; oz += (rnd() - 0.5) * w * 0.55; }
    // (Each sinks a little into the one below, so they touch.)
    block(out, f, new THREE.Vector3(ox, y + h * 0.5, oz), new THREE.Vector3(w, h * 0.6, w * (0.6 + rnd() * 0.35)), (rnd() - 0.5) * 0.34, rnd() * 6.28, rnd() * 50);
    y += h;
  }
}

/** The wind's grooves: uneven bands worn into the rock, -1 (deep) .. 0; `m` is how strongly they show here. */
const groove = (y: number, seed: number, m: number): number => -Math.pow(Math.abs(Math.sin(y * 2.9 + seed + 0.9 * Math.sin(y * 1.3 + seed))), 4) * m;

function capRock(out: Mass, f: Frame, rad: number, tall: number, rnd: () => number): void {
  const seed = rnd() * 40, ROWS = 56, SIDES = 56;
  const scoops = Array.from({ length: 11 }, () => ({ a: rnd() * 6.28, y: 0.2 + rnd() * 0.7, r: 0.22 + rnd() * 0.4, d: 0.12 + rnd() * 0.2 }));
  const waistAt = 0.2 + rnd() * 0.12, thin = 0.3 + rnd() * 0.16, longer = 0.65 + rnd() * 0.25;
  out.rings(f, ROWS, SIDES, false, (a, s, q) => {
    const t = a / (ROWS - 1), ph = (s / SIDES) * Math.PI * 2, cx = Math.cos(ph), cz = Math.sin(ph);
    // The wind blows along +x: it wears the windward side hollow low down, and leaves the cap reaching over the lee.
    const w = waistAt + 0.07 * lump(cx * 1.1, 0.3, cz * 1.1, seed + 9);
    const waist = 0.86 - thin * (1 - 0.35 * cx) * Math.exp(-(((t - w) / 0.17) ** 2)) + 0.2 * smooth(0.3, 0.6, t);
    const topAt = 0.72 + 0.16 * lump(cx * 1.2, 1, cz * 1.2, seed + 4);
    let r = waist * Math.sqrt(Math.max(0, 1 - Math.max(0, (t - topAt) / (1 - topAt)) ** 2.2));
    let dent = 0;
    for (const c of scoops) {
      const da = Math.atan2(Math.sin(ph - c.a), Math.cos(ph - c.a));
      dent += c.d * Math.exp(-((da / c.r) ** 2) - ((t - c.y) / (c.r * 0.36)) ** 2);
    }
    const g = groove(t * tall + 0.25 * lump(cx, t, cz, seed), seed, 0.5 + 0.5 * lump(cx * 1.5, t * 2, cz * 1.5, seed + 7));
    r *= 1 + 0.3 * lump(cx * 1.2, t * 2.4, cz * 1.2, seed) + 0.09 * lump(cx * 3.4, t * 8, cz * 3.4, seed * 2) + 0.03 * lump(cx * 9, t * 22, cz * 9, seed * 3) + 0.09 * g - Math.min(0.5, dent);
    q.set(cx * r * rad * 1.15 + 0.3 * rad * smooth(0.2, 1, t), t * (tall + 0.4) - 0.4 + 0.1 * r * tall * cx * smooth(0.5, 1, t), cz * r * rad * longer);
    return Math.max(0.35, 1 + 0.4 * g - Math.min(0.5, dent) * 1.3 - 0.3 * Math.exp(-(((t - w - 0.05) / 0.12) ** 2)));
  });
}

function windowRock(out: Mass, f: Frame, rad: number, tall: number, rnd: () => number): void {
  const seed = rnd() * 40, ROWS = 84, SIDES = 28;
  // A fin of rock worn through: a heavy uneven ring on edge, its lower third in the ground, so it stands on two legs.
  const sunk = tall * 0.42, hy = (tall + sunk) / 2, cy = hy - sunk;
  out.rings(f, ROWS, SIDES, true, (a, s, q) => {
    const u = (a / ROWS) * Math.PI * 2, v = (s / SIDES) * Math.PI * 2;
    const cu = Math.cos(u), su = Math.sin(u), cv = Math.cos(v), sv = Math.sin(v);
    const thick = rad * (0.4 + 0.12 * Math.max(0, -cu) + 0.2 * Math.max(0, -su) + 0.13 * lump(cu * 1.6, su * 1.6, 0.4, seed));
    const ex = rad * 1.12 - thick * 0.8, ey = hy - thick * 0.8;
    // (Squared-off shoulders, so it is a slab with a hole, not a hoop.)
    const k = 1 + 0.16 * Math.sin(u * 2) ** 2;
    const y = cy + ey * su * k;
    const g = groove(y + thick * cv * su, seed, 0.7);
    // The outside is craggy, the inside of the window worn smooth.
    const rough = 0.35 + 0.65 * smooth(-0.6, 0.4, cv);
    const w = thick * (1 + rough * (0.28 * lump(cu * 2.2, su * 2.2, sv, seed) + 0.1 * lump(cu * 6, su * 6, sv * 2, seed * 2) + 0.04 * lump(cu * 14, su * 14, sv * 4, seed * 3)) + 0.08 * g);
    q.set(cu * (ex * k + cv * w), y + su * cv * w, sv * w * 0.95 + rad * 0.12 * Math.sin(u * 2 + seed));
    return Math.max(0.4, 1 + 0.35 * g - 0.3 * Math.max(0, -cv));
  });
}

/** A tooth of granite: split down its length by cracks into columns that break off at different heights. */
function tooth(out: Mass, f: Frame, at: V, lean: V, rad: number, tall: number, tip: number, seed: number): void {
  const ROWS = 52, SIDES = 40;
  out.rings(f, ROWS + 1, SIDES, false, (a, s, q) => {
    const t = Math.min(1, a / (ROWS - 1)), ph = (s / SIDES) * Math.PI * 2 + t * 0.35;
    const cx = Math.cos(ph), cz = Math.sin(ph);
    // Which column this is, how deep in the crack beside it, and where that column snapped off.
    const c = (ph * 7) / (Math.PI * 2) + 0.4 * Math.sin(ph * 2 + seed), n = Math.floor(c), e = Math.abs(c - n - 0.5) * 2;
    const h1 = hash(((n % 7) + 7) % 7 + seed), snap = 0.3 + 0.75 * h1;
    const crack = Math.pow(e, 7);
    const step = t > snap ? 0.2 * smooth(0, 0.035, t - snap) : 0;
    const taper = tip + (1.25 - tip) * Math.pow(1 - t, 0.85);
    const r = a === ROWS ? 0 : rad * taper * (1 + 0.1 * (h1 - 0.5) - step - 0.17 * crack + 0.12 * lump(cx * 1.5, t * 6, cz * 1.5, seed) + 0.045 * lump(cx * 4, t * 24, cz * 4, seed * 2));
    q.set(at.x + cx * r + lean.x * t * t, at.y + t * (tall + 0.5) - 0.5, at.z + cz * r * 0.88 + lean.z * t * t);
    return Math.max(0.35, 1 - 0.6 * crack - (step > 0 && t - snap < 0.05 ? 0.25 : 0));
  });
}

function fang(out: Mass, f: Frame, rad: number, tall: number, rnd: () => number): void {
  const seed = rnd() * 40;
  // (Its tip is broken off flat, for the nest.) Two lesser teeth lean on it.
  tooth(out, f, new THREE.Vector3(), new THREE.Vector3(0.5, 0, 0), rad * 0.95, tall, 0.5, seed);
  tooth(out, f, new THREE.Vector3(-rad * 0.75, 0, rad * 0.35), new THREE.Vector3(-0.3, 0, 0.1), rad * 0.55, tall * 0.62, 0.12, seed + 5);
  tooth(out, f, new THREE.Vector3(rad * 0.35, 0, -rad * 0.8), new THREE.Vector3(0.1, 0, -0.35), rad * 0.45, tall * 0.4, 0.15, seed + 11);
  // Shards fallen round its foot.
  for (let i = 0; i < 6; i++) {
    const a = rnd() * 6.28, d = rad * (1.3 + rnd() * 0.6), r = 0.16 + rnd() * 0.24;
    block(out, f, new THREE.Vector3(Math.cos(a) * d, r * 0.3, Math.sin(a) * d), new THREE.Vector3(r * 1.3, r * 0.8, r), 0.5, rnd() * 6, rnd() * 50);
  }
}

/** The eagles' nest: a broad heap of dead branches laid round and round, hollow in the middle. */
function nest(out: Mass, f: Frame, tall: number, rnd: () => number): void {
  const R0 = 1.25, p = new THREE.Vector3(), d = new THREE.Vector3(), n1 = new THREE.Vector3(), n2 = new THREE.Vector3();
  for (let i = 0; i < 230; i++) {
    const layer = rnd(), a = rnd() * Math.PI * 2;
    const r = R0 * (0.45 + 0.5 * layer) * (0.85 + rnd() * 0.3);
    p.set(Math.cos(a) * r + 0.5, tall - 0.1 + layer * 0.62 + rnd() * 0.1, Math.sin(a) * r);
    // Mostly round the rim, some poking out.
    const poke = (rnd() - 0.35) * 0.9;
    d.set(-Math.sin(a) + Math.cos(a) * poke, (rnd() - 0.45) * 0.35, Math.cos(a) + Math.sin(a) * poke).normalize();
    const len = 0.6 + rnd() * 0.8, w = 0.016 + rnd() * 0.022, tone = rnd();
    n1.set(0, 1, 0).cross(d).normalize();
    n2.crossVectors(d, n1);
    out.rings(f, 3, 4, false, (b, s, q) => {
      const v = (s / 4) * Math.PI * 2, k = w * (1 - b * 0.3), bend = b === 1 ? 0.04 : 0;
      q.copy(p).addScaledVector(d, (b / 2 - 0.5) * len).addScaledVector(n1, Math.cos(v) * k).addScaledVector(n2, Math.sin(v) * k + bend);
      return tone;
    });
  }
}

function hash(x: number): number {
  const v = Math.sin(x * 12.9898 + 78.233) * 43758.5453;
  return v - Math.floor(v);
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
