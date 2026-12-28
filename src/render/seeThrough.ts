/**
 * Step 102 (Elliott: units are hard to see behind trees and other cover): a soft line in the tribe's colour round the
 * shape of a person, drawn only where something stands in front of them (tree crowns, buildings, rocks, a hill). One
 * draw: a card per person with a drawn figure on it, moved a little towards the camera and kept only where it is
 * BEHIND what is already drawn there, so neither the person nor those beside them set it off. Only people the player
 * can see now get one (main leaves out those hidden by the fog of war), so ambushes stay hidden. No textures.
 */
import * as THREE from 'three/webgpu';
import { abs, attribute, cameraPosition, clamp, cross, dot, float, length, max, min, normalize, sqrt, smoothstep, uniform, varying, vec2, vec3 } from 'three/tsl';
import { CUTOUT_LAYER } from './trees';
import { TRIBE_DYES } from './buildings';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

const CAP = 1024;
/** How far the cards are moved towards the camera (m): people and grass this close in front don't count as cover. */
const NEAR_M = 2.4;
/** The card: half its width and its height (m), a little larger than a person. */
const HALF_W = 0.75;
const TALL = 2.15;

/**
 * Step 198: who among a crowd is covered by someone else in it. For each person (x, y, z, size), how much of their line
 * is left: 0 where another stands well in front of them on the screen, 1 where nobody does, between the two at the edge.
 * Without this a battle seen from the side was scribbled over with the lines of everyone behind the front rank.
 */
export function clearOfOthers(p: Float32Array, n: number, eye: { x: number; y: number; z: number }, out: Float32Array): void {
  out.fill(1, 0, n);
  if (n < 2) return;
  let fx = 0, fy = 0, fz = 0;
  for (let i = 0; i < n; i++) { fx += p[i * 4] - eye.x; fy += p[i * 4 + 1] - eye.y; fz += p[i * 4 + 2] - eye.z; }
  const f = Math.hypot(fx, fy, fz) || 1; fx /= f; fy /= f; fz /= f;
  // The screen's sideways and upward ways (up: away from the planet's middle).
  let rx = fy * eye.z - fz * eye.y, ry = fz * eye.x - fx * eye.z, rz = fx * eye.y - fy * eye.x;
  const r = Math.hypot(rx, ry, rz);
  if (r < 1e-6) return;
  rx /= r; ry /= r; rz /= r;
  const hx = ry * fz - rz * fy, hy = rz * fx - rx * fz, hz = rx * fy - ry * fx;
  const U = new Float32Array(n), V = new Float32Array(n), D = new Float32Array(n), cells = new Map<number, number[]>();
  // Cells about a person wide at the crowd's middle distance; each person is put in every cell they cover.
  const cell = 2.5 / (f / n), key = (a: number, b: number): number => a * 65536 + b;
  for (let i = 0; i < n; i++) {
    const x = p[i * 4], y = p[i * 4 + 1], z = p[i * 4 + 2], m = Math.hypot(x, y, z) || 1, k = 1 + (0.9 * p[i * 4 + 3]) / m;
    const dx = x * k - eye.x, dy = y * k - eye.y, dz = z * k - eye.z, d = (D[i] = dx * fx + dy * fy + dz * fz);
    if (d < 0.5) { D[i] = 0; continue; }
    U[i] = (dx * rx + dy * ry + dz * rz) / d; V[i] = (dx * hx + dy * hy + dz * hz) / d;
    const w = (1.1 * p[i * 4 + 3]) / d, h = (1.9 * p[i * 4 + 3]) / d;
    const a0 = Math.floor((U[i] - w) / cell), a1 = Math.min(a0 + 12, Math.floor((U[i] + w) / cell)), b0 = Math.floor((V[i] - h) / cell), b1 = Math.min(b0 + 12, Math.floor((V[i] + h) / cell));
    for (let a = a0; a <= a1; a++) for (let b = b0; b <= b1; b++) { const g = key(a, b), l = cells.get(g); if (l) l.push(i); else cells.set(g, [i]); }
  }
  for (let i = 0; i < n; i++) {
    if (!D[i]) continue;
    for (const j of cells.get(key(Math.floor(U[i] / cell), Math.floor(V[i] / cell))) ?? []) {
      if (j === i || D[i] - D[j] < 1.2) continue;
      const s = p[j * 4 + 3], q = Math.max((Math.abs(U[i] - U[j]) * D[j]) / (1.1 * s), (Math.abs(V[i] - V[j]) * D[j]) / (1.9 * s));
      out[i] = Math.min(out[i], Math.max(0, Math.min(1, (q - 0.75) / 0.25)));
    }
  }
}

export class SeeThrough {
  readonly mesh: THREE.Mesh;
  enabled = true;
  /** The line's brightness (set against the exposure, so it reads the same by day and night). */
  readonly gain = uniform(1);
  /** One screen pixel at 1 m from the camera (m). */
  readonly pixel = uniform(0.0006);
  private readonly geom = new THREE.InstancedBufferGeometry();
  private readonly a = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4);
  private readonly b = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4);
  private readonly dyes = TRIBE_DYES.map((h) => {
    // The dyes' hue at an even brightness: dark blue and dark red read as well as yellow.
    const c = new THREE.Color(h);
    const m = Math.max(c.r, c.g, c.b, 1e-3);
    return new THREE.Color(c.r / m, c.g / m, c.b / m).lerp(new THREE.Color(1, 1, 1), 0.04);
  });
  private readonly plain = new THREE.Color(0.8, 0.76, 0.66);
  private n = 0;
  private readonly clear = new Float32Array(CAP);
  private readonly eye = new THREE.Vector3();
  /**
   * The same figures with nothing in front of them: the post chain draws these to a small picture of their own and lays
   * them over the weather's clouds (which are added to the finished picture, so no depth test there can find them).
   */
  readonly over = new THREE.Scene();

  constructor() {
    const g = this.geom;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a.setUsage(THREE.DynamicDrawUsage);
    this.b.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('xA', this.a);
    g.setAttribute('xB', this.b);
    g.instanceCount = 0;
    const mat = this.material(false);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    // Not in the depth prepass (layer 0): that would hide the ground behind it from the fog and the shading.
    this.mesh.layers.set(CUTOUT_LAYER);
    this.mesh.name = 'see-through';
    this.mesh.visible = false;
    const top = new THREE.Mesh(g, this.material(true));
    top.frustumCulled = false;
    top.name = 'see-through-clouds';
    this.over.add(top);
  }

  /** over: for the clouds (no depth test; lines a little wider, as that picture is smaller than the screen). */
  private material(over: boolean): THREE.MeshBasicNodeMaterial {
    const A: N = attribute('xA', 'vec4'), B: N = attribute('xB', 'vec4');
    const corner: N = attribute('position', 'vec3');
    const feet: N = A.xyz, size: N = A.w;
    const up: N = normalize(feet);
    const see: N = normalize((cameraPosition as N).sub(feet));
    const right: N = normalize(cross(up, see).add(vec3(1e-4, 0, 0)));
    // Up the screen; seen from above a standing person is short (never less than shoulders wide).
    const high: N = normalize(cross(see, right));
    const seen: N = max(sqrt(max(float(1).sub(dot(up, see).mul(dot(up, see))), 0)), 0.42);
    const mid: N = feet.add(up.mul(size.mul(0.9)));
    const mat = new THREE.MeshBasicNodeMaterial();
    mat.positionNode = mid
      .add(right.mul(corner.x.mul(HALF_W).mul(size)))
      .add(high.mul(corner.y.mul(TALL).sub(0.95).mul(size).mul(seen)))
      .add(see.mul(NEAR_M));
    // The figure: a head, a body and legs, as distances (m) in the card.
    const at: N = varying(vec2(corner.x.mul(HALF_W), corner.y.mul(TALL).sub(0.05)), 'vXAt');
    const line: N = varying(max(length((cameraPosition as N).sub(feet)).mul(this.pixel).mul(over ? 1.7 : 1.3), 0.022), 'vXLine');
    const capsule = (y0: number, y1: number, r: number): N => length(vec2(at.x, at.y.sub(clamp(at.y, y0, y1)))).sub(r);
    const d: N = min(min(length(at.sub(vec2(0, 1.58))).sub(0.15), capsule(0.82, 1.18, 0.25)), capsule(0.2, 0.8, 0.18));
    const edge: N = float(1).sub(smoothstep(line, line.mul(2.4), abs(d)));
    const fill: N = float(1).sub(smoothstep(-0.02, 0.02, d)).mul(0.16);
    mat.colorNode = (varying(B.xyz, 'vXDye') as N).mul(this.gain);
    mat.opacityNode = max(edge.mul(0.85), fill).mul(varying(B.w, 'vXOn') as N);
    mat.transparent = true;
    mat.depthWrite = false;
    if (over) mat.depthTest = false;
    else mat.depthFunc = THREE.GreaterDepth;
    mat.fog = false;
    mat.side = THREE.DoubleSide;
    mat.name = over ? 'see-through-clouds' : 'see-through';
    return mat;
  }

  begin(eye: THREE.Vector3): void {
    this.n = 0;
    this.eye.copy(eye);
  }

  /** A person: where the feet are drawn, how tall against a Kin, the tribe shown (-1 none), how strong (0..1). */
  add(feet: THREE.Vector3, size: number, tribe: number, on: number): void {
    if (this.n >= CAP) return;
    // Not through the planet: a person whose ground faces away from the camera is over the horizon.
    const x = this.eye.x - feet.x, y = this.eye.y - feet.y, z = this.eye.z - feet.z;
    const facing = (x * feet.x + y * feet.y + z * feet.z) / ((Math.hypot(x, y, z) || 1) * (feet.length() || 1));
    if (facing <= 0.02) return;
    const c = tribe < 0 ? this.plain : this.dyes[tribe % this.dyes.length];
    const o = this.n++ * 4;
    const a = this.a.array as Float32Array, b = this.b.array as Float32Array;
    a[o] = feet.x; a[o + 1] = feet.y; a[o + 2] = feet.z; a[o + 3] = size;
    b[o] = c.r; b[o + 1] = c.g; b[o + 2] = c.b; b[o + 3] = on * Math.min(1, (facing - 0.02) / 0.08);
  }

  end(): void {
    this.geom.instanceCount = this.n;
    this.over.visible = this.mesh.visible = this.enabled && this.n > 0;
    if (!this.mesh.visible) return;
    clearOfOthers(this.a.array as Float32Array, this.n, this.eye, this.clear);
    const b = this.b.array as Float32Array;
    for (let i = 0; i < this.n; i++) b[i * 4 + 3] *= this.clear[i];
    for (const x of [this.a, this.b]) {
      x.clearUpdateRanges();
      x.addUpdateRange(0, this.n * 4);
      x.needsUpdate = true;
    }
  }
}
