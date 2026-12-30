/**
 * What a blast throws up: clods of earth and stones and torn grass, solid and lit like everything else, that fly, bounce,
 * roll to rest and sink away; and dust in torn wisps that rolls out over the ground and thins. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { PLANET_RADIUS_M as R } from '../sim/planetConstants';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const { attribute, float, length, mix, mx_noise_float, normalLocal, positionLocal, smoothstep, uniform, uv, varying, vec2, vec3 } = tsl as any;

type Ground = (x: number, y: number, z: number) => number;

/** A piece in the air or at rest. */
export interface Piece {
  x: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; axis: THREE.Vector3; spin: number;
  size: THREE.Vector3; age: number; life: number; rest: boolean; bounce: number; drag: number;
  /** Held in the air by a spell: how high (m), and until which age (s); then it drops. */
  hang?: { high: number; until: number };
}

const GRAVITY = 14;
const up = new THREE.Vector3(), turn = new THREE.Quaternion();

/** One step of a piece: it falls, bounces with less each time, rolls to a stop on the ground and stays. */
export function stepPiece(p: Piece, dt: number, ground: Ground): void {
  p.age += dt;
  if (p.rest) return;
  up.copy(p.x).normalize();
  if (p.hang && p.age < p.hang.until) {
    // It comes up out of the ground slowly, floats a little up and down, and turns.
    const k = Math.min(1, p.age / 1.1), h = p.hang.high * (k * k * (3 - 2 * k)) * (1 + 0.12 * Math.sin(p.age * 2.3 + p.hang.high * 40));
    p.x.copy(up).multiplyScalar(R + ground(up.x, up.y, up.z) + p.size.y * 0.3 + h);
    p.q.premultiply(turn.setFromAxisAngle(p.axis, p.spin * dt)).normalize();
    return;
  }
  p.v.addScaledVector(up, -GRAVITY * dt).multiplyScalar(Math.max(0, 1 - p.drag * dt));
  p.x.addScaledVector(p.v, dt);
  p.q.premultiply(turn.setFromAxisAngle(p.axis, p.spin * dt)).normalize();
  up.copy(p.x).normalize();
  const floor = R + ground(up.x, up.y, up.z) + p.size.y * 0.3;
  if (p.x.length() > floor) return;
  p.x.copy(up).multiplyScalar(floor);
  const down = p.v.dot(up);
  if (down < 0) p.v.addScaledVector(up, -down * (1 + p.bounce));
  // The ground takes its speed along it, and its spin.
  p.v.multiplyScalar(0.62);
  p.spin *= 0.6;
  if (p.v.lengthSq() < 0.5) p.rest = true;
}

const rnd = (s: number): number => (Math.random() * 2 - 1) * s;
const Z = new THREE.Vector3(0, 0, 1);

/** A clod: a ball pushed about into a rough lump. */
function lump(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.5, 1), a = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < a.count; i++) {
    const x = a.getX(i), y = a.getY(i), z = a.getZ(i);
    const k = 1 + 0.26 * Math.sin(x * 17 + z * 11) + 0.2 * Math.sin(y * 23 - x * 13) - 0.18 * Math.abs(Math.sin(z * 19));
    a.setXYZ(i, x * k, y * k * 0.72, z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** A torn tuft: five bent blades from one root. */
function tuft(): THREE.BufferGeometry {
  const v: number[] = [];
  for (let k = 0; k < 5; k++) {
    const a = k * 1.26, c = Math.cos(a), s = Math.sin(a), h = 0.75 + 0.25 * Math.sin(k * 5), w = 0.07;
    const p = (t: number, side: number): number[] => [c * t * t * 0.45 - s * w * side * (1 - t), t * h - 0.2, s * t * t * 0.45 + c * w * side * (1 - t)];
    v.push(...p(0, -1), ...p(0, 1), ...p(0.55, -1), ...p(0.55, -1), ...p(0, 1), ...p(0.55, 1), ...p(0.55, -1), ...p(0.55, 1), ...p(1, 0));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

class Pieces {
  readonly mesh: THREE.InstancedMesh;
  readonly list: Piece[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly s = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  constructor(name: string, g: THREE.BufferGeometry, mat: THREE.Material, private readonly cap: number, private readonly ground: Ground) {
    mat.name = name;
    this.mesh = new THREE.InstancedMesh(g, mat, cap);
    this.mesh.name = name;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    // (Never zero of them: its pipeline would be built the first time one appears.)
    this.mesh.setMatrixAt(0, this.m.makeScale(0, 0, 0));
    this.mesh.count = 1;
    this.mesh.visible = false;
  }
  add(p: Piece): void {
    if (this.list.length >= this.cap) this.list.shift();
    this.list.push(p);
  }
  update(dt: number): void {
    if (!this.list.length && !this.mesh.visible) return;
    let n = 0, moved = false;
    for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i].age >= this.list[i].life) this.list.splice(i, 1);
    for (const p of this.list) {
      stepPiece(p, dt, this.ground);
      // It sinks into the ground at the end, never blinks out.
      const going = Math.max(0, 1 - (p.life - p.age) / 1.2);
      up.copy(p.x).normalize();
      this.mesh.setMatrixAt(n++, this.m.compose(this.p.copy(p.x).addScaledVector(up, -going * p.size.y), p.q, this.s.copy(p.size)));
      moved = true;
    }
    this.mesh.count = Math.max(1, n);
    this.mesh.visible = n > 0;
    if (moved) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

interface Puff { x: THREE.Vector3; v: THREE.Vector3; size: number; grow: number; age: number; life: number; k: number; seed: number; turn: number; lit: number }

/** Dust: torn wisps that catch the light from above, and the blast's own light while they are fresh. */
export class Dust {
  readonly mesh: THREE.InstancedMesh;
  readonly list: Puff[] = [];
  readonly day = uniform(1);
  /** How fast it goes on rising by itself (m/s): steam. */
  lift = 0;
  /** Its colour (it may be changed: the storm's dust has the land's). */
  readonly earth: N;
  private readonly info: THREE.InstancedBufferAttribute;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly spin = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  constructor(name: string, earth: THREE.Color, glow: THREE.Color, private readonly cap: number, private readonly ground: Ground) {
    const g = new THREE.PlaneGeometry(1, 1), mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    this.earth = uniform(earth.clone());
    this.info = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('dI', this.info);
    const I: N = varying(attribute('dI', 'vec4')), age: N = I.x, seed: N = I.y;
    const p: N = uv().mul(2).sub(1), r: N = length(p);
    const n1: N = mx_noise_float(vec3(p.mul(1.4).add(vec2(seed.mul(41), seed.mul(17))), age.mul(0.8)));
    const n2: N = mx_noise_float(vec3(p.mul(3.9).add(n1.mul(1.4)).add(seed.mul(63)), age.mul(1.5)));
    const body: N = float(0.9).sub(r).add(n1.mul(0.7)).add(n2.mul(0.4)).sub(age.mul(0.6));
    const thick: N = smoothstep(0, 0.85, body).mul(smoothstep(1, 0.65, r));
    // Lighter where it is thin and folded up toward the light, darker in its folds.
    const shade: N = n2.mul(0.45).add(n1.mul(0.25)).add(0.85).sub(thick.mul(0.25));
    mat.colorNode = vec3(this.earth).mul(shade).mul(this.day as N).add(vec3(glow.r, glow.g, glow.b).mul(I.w).mul(thick.oneMinus().mul(0.6).add(0.4)));
    mat.opacityNode = mix(float(0), thick, I.z).mul(smoothstep(0, 0.06, age)).mul(smoothstep(1, 0.4, age));
    mat.fog = true;
    mat.name = name;
    this.mesh = new THREE.InstancedMesh(g, mat, cap);
    this.mesh.name = name;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.setMatrixAt(0, this.m.makeScale(0, 0, 0));
    this.mesh.count = 1;
    this.mesh.visible = false;
  }
  add(x: THREE.Vector3, v: THREE.Vector3, size: number, grow: number, life: number, k: number, lit: number): void {
    if (this.list.length >= this.cap) this.list.shift();
    this.list.push({ x: x.clone(), v: v.clone(), size, grow, age: 0, life, k, lit, seed: Math.random(), turn: rnd(0.7) });
  }
  update(dt: number, camera: THREE.Camera): void {
    if (!this.list.length && !this.mesh.visible) return;
    for (let i = this.list.length - 1; i >= 0; i--) {
      this.list[i].age += dt;
      if (this.list[i].age >= this.list[i].life) this.list.splice(i, 1);
    }
    let n = 0;
    for (const w of this.list) {
      w.v.multiplyScalar(Math.max(0, 1 - 2.6 * dt));
      w.x.addScaledVector(w.v, dt);
      if (this.lift) w.x.addScaledVector(up.copy(w.x).normalize(), this.lift * dt);
      const size = w.size + w.grow * Math.sqrt(w.age);
      // It rolls over the ground, not into it.
      up.copy(w.x).normalize();
      const low = R + this.ground(up.x, up.y, up.z) + size * 0.3;
      if (w.x.length() < low) w.x.copy(up).multiplyScalar(low);
      this.spin.setFromAxisAngle(Z, w.seed * 6.28 + w.turn * w.age);
      this.q.copy(camera.quaternion).multiply(this.spin);
      this.mesh.setMatrixAt(n, this.m.compose(w.x, this.q, this.s.setScalar(size)));
      this.info.setXYZW(n++, w.age / w.life, w.seed, w.k, w.lit * Math.exp(-w.age * 7));
    }
    this.mesh.count = Math.max(1, n);
    this.mesh.visible = n > 0;
    this.mesh.instanceMatrix.needsUpdate = this.info.needsUpdate = true;
  }
}

export class Debris {
  readonly group = new THREE.Group();
  private readonly clods: Pieces;
  private readonly tufts: Pieces;
  private readonly dust: Dust;
  private readonly ground: Ground;

  constructor(name: string, earth: THREE.Color, dust: THREE.Color, grass: THREE.Color, glow: THREE.Color, ground: Ground) {
    const soil = new THREE.MeshStandardNodeMaterial({ roughness: 0.96, metalness: 0 });
    // Dark earth, paler and stonier in patches, darker below.
    const grain: N = mx_noise_float(positionLocal.mul(5)), e: N = vec3(earth.r, earth.g, earth.b);
    soil.colorNode = mix(e.mul(0.6), e.mul(1.9), smoothstep(-0.35, 0.55, grain.add(normalLocal.y.mul(0.25))));
    const blade = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
    blade.colorNode = mix(e, vec3(grass.r, grass.g, grass.b), smoothstep(-0.15, 0.25, positionLocal.y));
    this.clods = new Pieces(name + '-clods', lump(), soil, 160, ground);
    this.tufts = new Pieces(name + '-tufts', tuft(), blade, 120, ground);
    this.ground = ground;
    this.dust = new Dust(name + '-dust', dust, glow, 160, ground);
    this.group.add(this.clods.mesh, this.tufts.mesh, this.dust.mesh);
  }

  /** How light the land is, 0..1 (the dust has no light of its own). */
  set day(k: number) {
    this.dust.day.value = k;
  }

  /** How much of the blast's light is on the dust it throws up. */
  ownLight = 1;
  /** The dust's colour, for the land it is on. */
  colour(c: THREE.Color): void { (this.dust.earth.value as THREE.Color).copy(c); }
  /** One puff of dust: where, how fast, its size and how it grows, how long, how thick, how much light from below it. */
  plume(x: THREE.Vector3, v: THREE.Vector3, size: number, grow: number, life: number, k: number, lit: number): void { this.dust.add(x, v, size * (0.75 + Math.random() * 0.5), grow, life, k, lit); }

  /** Thrown from a spot: n clods and m tufts from within r m at about v m/s, lying for `life` s, and `puffs` of dust. */
  burst(at: THREE.Vector3, r: number, n: number, m: number, v: number, life: number, puffs: number, puffSize: number): void {
    const u = at.clone().normalize(), e1 = new THREE.Vector3(0, 1, 0).cross(u).normalize(), e2 = u.clone().cross(e1);
    const out = (a: number): THREE.Vector3 => e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a));
    for (let k = 0; k < n + m; k++) {
      const grass = k >= n, d = out(Math.random() * 6.283), far = Math.sqrt(Math.random());
      const big = grass ? 0.22 + Math.random() * 0.2 : Math.random() < 0.15 ? 0.2 + Math.random() * 0.12 : 0.05 + Math.random() * 0.11;
      (grass ? this.tufts : this.clods).add({
        x: at.clone().addScaledVector(d, far * r * 0.5).addScaledVector(u, 0.1),
        // Those from the middle go up, those from the edge go out; big ones not so far.
        v: d.multiplyScalar(v * (0.25 + 0.75 * far) * (0.5 + Math.random() * 0.6)).addScaledVector(u, v * (1.15 - 0.6 * far) * (0.55 + Math.random() * 0.6)).multiplyScalar(grass ? 0.8 : 1.12 - big),
        q: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(rnd(1), rnd(1), rnd(1)).normalize(), Math.random() * 6),
        axis: new THREE.Vector3(rnd(1), rnd(1), rnd(1)).normalize(), spin: 5 + Math.random() * 12,
        size: grass ? new THREE.Vector3(big, big, big) : new THREE.Vector3(big * (0.8 + Math.random() * 0.5), big * (0.6 + Math.random() * 0.5), big * (0.8 + Math.random() * 0.5)),
        age: 0, life: life * (0.7 + Math.random() * 0.3), rest: false, bounce: grass ? 0.05 : 0.38, drag: grass ? 1.6 : 0.15,
      });
    }
    for (let k = 0; k < puffs; k++) {
      // Three in five roll out low in a ring; the rest go up with the earth.
      const low = k % 5 > 1, d = out((k / puffs) * 6.283 * 2 + rnd(0.3));
      const p = at.clone().addScaledVector(d, r * (low ? 0.35 : 0.12)).addScaledVector(u, low ? 0.3 : 0.6);
      const w = d.multiplyScalar(low ? 5 + Math.random() * 4 : rnd(1.2)).addScaledVector(u, low ? 0.5 + Math.random() * 0.6 : 3 + Math.random() * 3.5);
      this.dust.add(p, w, puffSize * (0.6 + Math.random() * 0.5), puffSize * (low ? 1.1 : 0.9), 1.3 + Math.random() * 1.5, low ? 0.85 : 1, 0.3 * this.ownLight);
    }
  }

  /** Stones and crumbs of earth that rise within r m of a spot and hang there for `until` s, then drop and lie. */
  hang(at: THREE.Vector3, r: number, n: number, high: number, until: number, life: number): void {
    const u = at.clone().normalize(), e1 = new THREE.Vector3(0, 1, 0).cross(u).normalize(), e2 = u.clone().cross(e1);
    for (let k = 0; k < n; k++) {
      const a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * r, grass = k % 6 === 5;
      const big = grass ? 0.2 + Math.random() * 0.12 : Math.random() < 0.18 ? 0.17 + Math.random() * 0.12 : 0.045 + Math.random() * 0.08;
      const x = at.clone().addScaledVector(e1, Math.cos(a) * d).addScaledVector(e2, Math.sin(a) * d).normalize();
      (grass ? this.tufts : this.clods).add({
        x: x.multiplyScalar(R + this.ground(x.x, x.y, x.z)), v: new THREE.Vector3(),
        q: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(rnd(1), rnd(1), rnd(1)).normalize(), Math.random() * 6),
        axis: new THREE.Vector3(rnd(1), rnd(1), rnd(1)).normalize(), spin: 0.4 + Math.random() * 1.2,
        size: grass ? new THREE.Vector3(big, big, big) : new THREE.Vector3(big * (0.8 + Math.random() * 0.5), big * (0.6 + Math.random() * 0.5), big * (0.8 + Math.random() * 0.5)),
        age: -Math.random() * 0.5, life: life * (0.75 + Math.random() * 0.25), rest: false, bounce: 0.2, drag: 0.15,
        hang: { high: high * (0.35 + Math.random() * 0.9), until: until + Math.random() * 0.06 },
      });
    }
  }

  /** Dust rolling out low from a ring r m round a spot, at about v m/s. */
  skirt(at: THREE.Vector3, r: number, n: number, v: number, size: number, k = 1): void {
    const u = at.clone().normalize(), e1 = new THREE.Vector3(0, 1, 0).cross(u).normalize(), e2 = u.clone().cross(e1);
    for (let i = 0; i < n; i++) {
      const a = ((i + Math.random()) / n) * 6.283, d = e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a));
      const p = at.clone().addScaledVector(d, r * (0.9 + Math.random() * 0.15)).normalize();
      p.multiplyScalar(R + this.ground(p.x, p.y, p.z) + 0.2);
      this.dust.add(p, d.multiplyScalar(v * (0.7 + Math.random() * 0.6)).addScaledVector(u, 0.2 + Math.random() * 0.3), size * (0.7 + Math.random() * 0.5), size * 0.8, 1.2 + Math.random() * 1.3, k, 0.15 * this.ownLight);
    }
  }

  update(dt: number, camera: THREE.Camera): void {
    this.clods.update(dt);
    this.tufts.update(dt);
    this.dust.update(dt, camera);
  }
}
