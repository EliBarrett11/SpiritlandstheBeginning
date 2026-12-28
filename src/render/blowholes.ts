import * as THREE from 'three/webgpu';
import { abs, dot, float, int, mix, normalize, normalWorldGeometry, positionWorld, pow, smoothstep, texture, uv, vec3, attribute, length, vec2 } from 'three/tsl';
import type { TerrainTextures } from './terrainTextures';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { R, valueNoise } from './terrainMath';
import { BLOWHOLES, sinceBlast, type BlowholeList } from '../sim/blowholes';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** Spray puffs per hole, and how long one blast's spray lasts in the air (s). */
const PUFFS = 140;
const LIFE_S = 2.4;
const TICK_S = 0.1;
const G = 9.8;

/**
 * Step 64i: blowhole rocks drawn (render only; the rules place them and time each blast, src/sim/blowholes.ts). A
 * low shelf of dark, wet, pitted rock at the sea's edge, sloping into the water, its black vent on top; on each
 * blast a column of white spray shoots 10-18 m up, leaning out over the sea, and drifts down as mist. The rock is
 * one static mesh; the spray is one instanced set of soft billboards placed each frame from the rules' beat.
 */
export class BlowholeView {
  readonly group = new THREE.Group();
  private readonly spray: THREE.InstancedMesh | null = null;
  private readonly vents: { p: THREE.Vector3; up: THREE.Vector3; sea: THREE.Vector3; side: THREE.Vector3 }[] = [];
  private readonly fade: THREE.InstancedBufferAttribute | null = null;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  /** Tools: hold every hole's spray this many seconds into a blast (null: follow the rules' beat). */
  hold: number | null = null;

  constructor(private readonly list: BlowholeList, tex: TerrainTextures, ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'blowholes';
    if (!list.count) return;
    const shelves: THREE.BufferGeometry[] = [];
    for (let k = 0; k < list.count; k++) {
      const up = new THREE.Vector3(list.pos[k * 3], list.pos[k * 3 + 1], list.pos[k * 3 + 2]).normalize();
      const sea = new THREE.Vector3(list.sea[k * 3], list.sea[k * 3 + 1], list.sea[k * 3 + 2]);
      sea.addScaledVector(up, -sea.dot(up)).normalize();
      const side = new THREE.Vector3().crossVectors(up, sea).normalize();
      const g = ground(up.x, up.y, up.z);
      const p = up.clone().multiplyScalar(R + g + 1.4);
      this.vents.push({ p, up, sea, side });
      shelves.push(shelfGeometry(up, sea, side, k, ground));
    }
    const geo = shelves.length > 1 ? mergeShelves(shelves) : shelves[0];
    geo.computeBoundingSphere();
    const rock = new THREE.Mesh(geo, rockMaterial(tex, this.vents.map((v) => v.p)));
    rock.castShadow = true;
    rock.receiveShadow = true;
    rock.name = 'blowhole-rock';
    this.group.add(rock);
    // Spray: soft round puffs, white, faded per puff.
    const n = list.count * PUFFS;
    const quad = new THREE.PlaneGeometry(1, 1);
    const fade = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    quad.setAttribute('iFade', fade);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const d: N = length(uv().sub(vec2(0.5)));
    const soft: N = smoothstep(0.5, 0.05, d);
    const f: N = attribute('iFade', 'float');
    mat.colorNode = vec3(0.93, 0.96, 0.98);
    mat.opacityNode = soft.mul(soft).mul(f);
    mat.name = 'blowhole-spray';
    const mesh = new THREE.InstancedMesh(quad, mat, n);
    mesh.frustumCulled = false;
    mesh.name = 'blowhole-spray';
    mesh.renderOrder = 3;
    this.spray = mesh;
    this.fade = fade;
    this.group.add(mesh);
  }

  /** Each frame: every puff of every hole's latest blast, billboarded to the camera. */
  update(tick: number, alpha: number, camera: THREE.Camera): void {
    const mesh = this.spray, fade = this.fade;
    if (!mesh || !fade) return;
    // (Between blasts there is nothing in the air to place, send or draw.)
    let live = this.hold !== null;
    for (let k = 0; k < this.list.count && !live; k++) live = (sinceBlast(this.list, k, tick) + alpha - BLOWHOLES.blastTicks) * TICK_S <= LIFE_S;
    mesh.visible = live;
    if (!live) return;
    const F = fade.array as Float32Array;
    for (let k = 0; k < this.list.count; k++) {
      const vent = this.vents[k];
      const t = this.hold ?? (sinceBlast(this.list, k, tick) + alpha) * TICK_S;
      for (let i = 0; i < PUFFS; i++) {
        const n = k * PUFFS + i;
        // Each puff leaves the vent a little after the first (the gush lasts blastTicks), with its own speed and drift.
        const h1 = hash(k * 131 + i * 7.13), h2 = hash(k * 17 + i * 3.71), h3 = hash(k * 59 + i * 11.3);
        const t0 = (i / PUFFS) * BLOWHOLES.blastTicks * TICK_S;
        const a = t - t0;
        if (a < 0 || a > LIFE_S) {
          F[n] = 0;
          this.m.makeScale(0, 0, 0);
          mesh.setMatrixAt(n, this.m);
          continue;
        }
        // A narrow, fast core and a wider, slower sheath of spray round it.
        const core = i % 3 === 0;
        const vUp = core ? 26 + 8 * h1 : 14 + 10 * h1;
        const vSea = (core ? 0.6 : 1.4) + 2.4 * h2;
        const vSide = (h3 - 0.5) * (core ? 1.2 : 4.5);
        // Up against gravity, but spray is light: slowed by the air (a little drag), then drifting down as mist.
        const drag = 1 - Math.exp(-a * 2.2);
        const height = Math.max(0, (vUp / 2.2) * drag - 0.5 * G * 0.35 * a * a);
        this.v.copy(vent.p).addScaledVector(vent.up, height).addScaledVector(vent.sea, vSea * a).addScaledVector(vent.side, vSide * a);
        const size = (core ? 0.5 : 0.8) + (core ? 1.6 : 3.4) * Math.min(1, a / 1.4) + 0.8 * h2;
        F[n] = Math.min(1, a * 10) * Math.pow(1 - a / LIFE_S, 1.4) * (0.4 + 0.4 * h1);
        this.q.copy(camera.quaternion);
        this.s.set(size, size, size);
        this.m.compose(this.v, this.q, this.s);
        mesh.setMatrixAt(n, this.m);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    fade.needsUpdate = true;
  }
}

function hash(x: number): number {
  const s = Math.sin(x * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

/** A low shelf of rock about 7 m along the shore and 5 m out, highest just inland of the vent, sloping into the sea. */
function shelfGeometry(up: THREE.Vector3, sea: THREE.Vector3, side: THREE.Vector3, k: number, ground: (x: number, y: number, z: number) => number): THREE.BufferGeometry {
  const geo = mergeVertices(new THREE.IcosahedronGeometry(1, 4).deleteAttribute('normal').deleteAttribute('uv'));
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const q = new THREE.Vector3(), w = new THREE.Vector3();
  const g0 = ground(up.x, up.y, up.z);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    // Local: x along the shore (side), y up, z out to sea. Flat-topped, pitted, the seaward edge lower.
    const lump = 1 + 0.18 * valueNoise(x * 2.2 + k, y * 2.2, z * 2.2) + 0.08 * valueNoise(x * 6, y * 6 + k, z * 6);
    const lx = x * 4.8 * lump, lz = z * 3.8 * lump;
    let ly = y > 0 ? (Math.min(y, 0.6) * 2.6 + 0.35 * valueNoise(x * 4 + k, z * 4, 1.7)) * lump : y * 1.5;
    ly -= Math.max(0, lz) * 0.22;
    q.copy(up).multiplyScalar(R).addScaledVector(side, lx).addScaledVector(sea, lz);
    const along = q.length();
    q.divideScalar(along);
    // A rigid shelf: built on the vent's own ground height (the land round it covers what dips under it).
    void q;
    const g = g0;
    w.copy(q).multiplyScalar(R + g + ly);
    pos.setXYZ(i, w.x, w.y, w.z);
  }
  geo.computeVertexNormals();
  return geo;
}

function mergeShelves(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let n = 0, m = 0;
  for (const p of parts) { n += p.attributes.position.count; m += p.index ? p.index.count : 0; }
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), idx = new Uint32Array(m);
  let o = 0, io = 0;
  for (const p of parts) {
    pos.set(p.attributes.position.array as Float32Array, o * 3);
    nor.set(p.attributes.normal.array as Float32Array, o * 3);
    const ix = p.index!.array;
    for (let i = 0; i < ix.length; i++) idx[io + i] = ix[i] + o;
    o += p.attributes.position.count;
    io += ix.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/** Dark wet basalt (the ground arrays' cliff rock, darkened): glossy where wet, a black vent mouth on top. */
function rockMaterial(tex: TerrainTextures, vents: THREE.Vector3[]): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  const layer = Math.max(0, tex.manifest.materials.findIndex((m: { name: string }) => m.name === 'cliff'));
  const tile = (tex.manifest.materials[layer]?.tileM ?? 4) * 0.8;
  const p: N = positionWorld;
  const n: N = normalize(normalWorldGeometry);
  const pt: N = p.div(tile);
  const bw0: N = pow(abs(n), vec3(4));
  const bw: N = bw0.div(bw0.x.add(bw0.y).add(bw0.z));
  const sampleC = (u: N): N => texture(tex.colour, u).depth(int(layer)).rgb;
  const rockC: N = sampleC(vec2(pt.z, pt.y)).mul(bw.x).add(sampleC(vec2(pt.x, pt.z)).mul(bw.y)).add(sampleC(vec2(pt.x, pt.y)).mul(bw.z));
  const facing: N = dot(n, normalize(p));
  let colour: N = rockC.mul(vec3(0.38, 0.37, 0.38));
  // The vent: black within ~0.9 m of the nearest vent mouth.
  let vent: N = float(0);
  for (const v of vents) vent = vent.max(smoothstep(1.1, 0.5, length(p.sub(vec3(v.x, v.y, v.z)))));
  colour = mix(colour, vec3(0.01, 0.01, 0.012), vent);
  mat.colorNode = colour;
  // Wet: smooth on the sides (spray and waves), rough on the dry top.
  mat.roughnessNode = mix(float(0.22), float(0.75), smoothstep(0.3, 0.85, facing));
  mat.name = 'blowhole-rock';
  return mat;
}
