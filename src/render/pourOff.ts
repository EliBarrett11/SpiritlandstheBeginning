/**
 * Greenwild's monsoon: water pouring off the leaves. Thin streams hang from the crowns of the jungle's trees near the
 * place looked at, and break into drops on their way down. The graphics card moves the water; which trees have some is
 * worked out again only when the camera has moved on. Looks only.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { CANE, CROWN, MANGROVE, PADDLE, PALM, type TreeList } from '../sim/trees';
import { airMaterial, cards } from './airFx';
import { seaTime } from './sea';
import { cubeToDir, R } from './terrainMath';
import { TREE_HEIGHT } from './treeShapes';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
const { abs, attribute, cameraPosition, cross, float, length, max, mix, normalize, positionGeometry, sin, smoothstep, uniform, varying, vec4 } = TSL as any;

export const STREAMS = 700;
/** How far out from the trunk and how high up (share of the tree's height) the water leaves each kind of tree, and in how many streams. */
export const POURS: Record<number, { out: number; from: number; n: number }> = {
  [CROWN]: { out: 5.5, from: 0.72, n: 9 }, [PALM]: { out: 2.4, from: 0.86, n: 5 }, [PADDLE]: { out: 1.5, from: 0.7, n: 4 }, [CANE]: { out: 1.1, from: 0.7, n: 2 }, [MANGROVE]: { out: 1.9, from: 0.75, n: 4 },
};
const hash = (n: number): number => { const s = Math.sin(n * 12.9898 + 4.1414) * 43758.5453; return s - Math.floor(s); };

export class PourView {
  readonly mesh: THREE.Mesh;
  amount = 1;
  /** Tools: streams drawn now. */
  count = 0;
  private readonly trees: number[] = [];
  private readonly dirs: Float32Array;
  private readonly spots: THREE.InstancedBufferAttribute;
  private readonly uAlpha = uniform(0);
  private readonly uLight = uniform(new THREE.Color(1, 1, 1));
  private readonly last = new THREE.Vector3(1e9, 0, 0);
  private wait = 0;

  constructor(private readonly list: TreeList, private readonly ground: (x: number, y: number, z: number) => number, private readonly standing: (tree: number) => boolean) {
    for (let t = 0; t < list.count; t++) if (POURS[list.species[t]] && !list.giant[t]) this.trees.push(t);
    this.dirs = new Float32Array(this.trees.length * 3);
    const v = [0, 0, 0];
    this.trees.forEach((t, n) => {
      cubeToDir(list.face[t], list.i[t] + list.u[t] / 256, list.j[t] + list.v[t] / 256, v);
      const l = Math.hypot(v[0], v[1], v[2]);
      this.dirs.set([v[0] / l, v[1] / l, v[2] / l], n * 3);
    });
    const g = cards(STREAMS);
    this.spots = new THREE.InstancedBufferAttribute(new Float32Array(STREAMS * 4), 4);
    this.spots.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('spot', this.spots);
    const m = airMaterial('water off the leaves');
    const s: N = attribute('seed', 'vec4'), q: N = attribute('spot', 'vec4');
    const up = normalize(q.xyz), fall = q.w, y = positionGeometry.y;
    const p0 = q.xyz.sub(up.mul(y.mul(fall)));
    const dist = length(p0.sub(cameraPosition));
    const across = normalize(cross(up, cameraPosition.sub(p0)));
    // (It starts as a thread and spreads as it breaks up.)
    const wide = max(s.w.mul(0.14).add(0.12).mul(y.mul(1.9).add(0.45)), dist.mul(0.0022));
    m.positionNode = p0.add(across.mul(positionGeometry.x.mul(wide)));
    const x: N = varying(positionGeometry.x.mul(2)), d: N = varying(y), down: N = varying(y.mul(fall)), id: N = varying(s.x.mul(17));
    // A few threads side by side that tear as they fall (never beads alone: those look like rain); each stream swells and thins.
    const thread = (k: number, at: number, w: number): N => {
      const sway = sin(down.mul(1.3 + k * 0.4).sub(seaTime.mul(9 + k)).add(id.mul(3 + k))).mul(0.16).mul(d.add(0.25));
      const torn = smoothstep(-0.55, 0.5, sin(down.mul(2.3 + k * 0.7).sub(seaTime.mul(15 + k * 1.7)).add(id.mul(7 + k * 3))).add(sin(down.mul(5.1 - k).sub(seaTime.mul(23))).mul(0.5)));
      return smoothstep(w, 0, abs(x.sub(at).sub(sway))).mul(mix(1, torn, smoothstep(0.05, 0.5, d)));
    };
    const water = thread(0, 0, 0.42).add(thread(1, -0.42, 0.3).mul(0.7)).add(thread(2, 0.45, 0.26).mul(0.6)).add(float(1).sub(x.mul(x)).mul(0.14));
    const swell = varying(sin(seaTime.mul(s.y.mul(0.7).add(0.5)).add(s.z.mul(40))).mul(0.35).add(0.65).mul(smoothstep(110, 60, dist)).mul(smoothstep(1.5, 5, dist)).mul(this.uAlpha));
    m.colorNode = vec4(this.uLight, water.min(1).mul(smoothstep(1, 0.8, d)).mul(smoothstep(0, 0.04, d)).mul(swell).mul(0.6));
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = m.name;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.visible = false;
  }

  /** `pour`: how much of a monsoon is over the place looked at (0..1). */
  update(focus: THREE.Vector3, altitude: number, pour: number, light: number, dt: number): void {
    const near = 1 - Math.min(1, Math.max(0, (altitude - 60) / 40));
    this.mesh.visible = pour > 0.05 && near > 0 && this.amount >= 0.3 && this.trees.length > 0;
    if (!this.mesh.visible) { this.last.set(1e9, 0, 0); return; }
    this.uAlpha.value = pour * near;
    this.uLight.value.setRGB(0.07 + 0.68 * light, 0.09 + 0.74 * light, 0.13 + 0.78 * light);
    this.wait -= dt;
    if (this.last.distanceTo(focus) * R < 6 && this.wait > 0) return;
    this.wait = 2;
    this.last.copy(focus);
    this.place(focus, Math.min(80, 22 + altitude));
  }

  private place(focus: THREE.Vector3, reach: number): void {
    const a = this.spots.array as Float32Array, D = this.dirs, most = Math.round(STREAMS * Math.min(1, this.amount)), cos = Math.cos(reach / R);
    const near: [number, number][] = [];
    for (let n = 0; n < this.trees.length; n++) {
      const c = D[n * 3] * focus.x + D[n * 3 + 1] * focus.y + D[n * 3 + 2] * focus.z;
      if (c > cos && this.standing(this.trees[n])) near.push([c, n]);
    }
    near.sort((p, q) => q[0] - p[0]);
    const up = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), p = new THREE.Vector3();
    let k = 0;
    for (const [, n] of near) {
      if (k >= most) break;
      const t = this.trees[n], how = POURS[this.list.species[t]], [lo, hi] = TREE_HEIGHT[this.list.species[t] as keyof typeof TREE_HEIGHT];
      const share = this.list.size[t] / 255, tall = lo + (hi - lo) * share, foot = this.list.groundCm[t] / 100;
      up.fromArray(D, n * 3);
      e1.set(0.31, 0.83, 0.47).cross(up).normalize();
      e2.crossVectors(up, e1);
      for (let j = 0; j < how.n && k < most; j++, k++) {
        const r = how.out * (0.55 + 0.45 * hash(t * 3.7 + j)) * (0.75 + 0.25 * share), w = (j + hash(t + j * 7.3) * 0.7) * (6.283 / how.n);
        p.copy(up).multiplyScalar(R).addScaledVector(e1, Math.cos(w) * r).addScaledVector(e2, Math.sin(w) * r).normalize();
        const g = Math.max(0, this.ground(p.x, p.y, p.z)), top = foot + tall * how.from * (0.86 + 0.14 * hash(t * 1.9 + j * 3.1));
        a.set([p.x * (R + top), p.y * (R + top), p.z * (R + top), Math.max(0, top - g)], k * 4);
      }
    }
    this.count = k;
    this.spots.needsUpdate = true;
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = k;
  }
}
