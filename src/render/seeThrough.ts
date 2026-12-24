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
    return new THREE.Color(c.r / m, c.g / m, c.b / m).lerp(new THREE.Color(1, 1, 1), 0.12);
  });
  private readonly plain = new THREE.Color(0.8, 0.76, 0.66);
  private n = 0;

  constructor() {
    const g = this.geom;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a.setUsage(THREE.DynamicDrawUsage);
    this.b.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('xA', this.a);
    g.setAttribute('xB', this.b);
    g.instanceCount = 0;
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
    const line: N = varying(max(length((cameraPosition as N).sub(feet)).mul(this.pixel).mul(1.3), 0.022), 'vXLine');
    const capsule = (y0: number, y1: number, r: number): N => length(vec2(at.x, at.y.sub(clamp(at.y, y0, y1)))).sub(r);
    const d: N = min(min(length(at.sub(vec2(0, 1.58))).sub(0.15), capsule(0.82, 1.18, 0.25)), capsule(0.2, 0.8, 0.18));
    const edge: N = float(1).sub(smoothstep(line, line.mul(2.4), abs(d)));
    const fill: N = float(1).sub(smoothstep(-0.02, 0.02, d)).mul(0.16);
    mat.colorNode = (varying(B.xyz, 'vXDye') as N).mul(this.gain);
    mat.opacityNode = max(edge.mul(0.85), fill).mul(varying(B.w, 'vXOn') as N);
    mat.transparent = true;
    mat.depthWrite = false;
    mat.depthFunc = THREE.GreaterDepth;
    mat.fog = false;
    mat.side = THREE.DoubleSide;
    mat.name = 'see-through';
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    // Not in the depth prepass (layer 0): that would hide the ground behind it from the fog and the shading.
    this.mesh.layers.set(CUTOUT_LAYER);
    this.mesh.name = 'see-through';
    this.mesh.visible = false;
  }

  begin(): void {
    this.n = 0;
  }

  /** A person: where the feet are drawn, how tall against a Kin, the tribe shown (-1 none), how strong (0..1). */
  add(feet: THREE.Vector3, size: number, tribe: number, on: number): void {
    if (this.n >= CAP) return;
    const c = tribe < 0 ? this.plain : this.dyes[tribe % this.dyes.length];
    const o = this.n++ * 4;
    const a = this.a.array as Float32Array, b = this.b.array as Float32Array;
    a[o] = feet.x; a[o + 1] = feet.y; a[o + 2] = feet.z; a[o + 3] = size;
    b[o] = c.r; b[o + 1] = c.g; b[o + 2] = c.b; b[o + 3] = on;
  }

  end(): void {
    this.geom.instanceCount = this.n;
    this.mesh.visible = this.enabled && this.n > 0;
    if (!this.mesh.visible) return;
    for (const x of [this.a, this.b]) {
      x.clearUpdateRanges();
      x.addUpdateRange(0, this.n * 4);
      x.needsUpdate = true;
    }
  }
}
