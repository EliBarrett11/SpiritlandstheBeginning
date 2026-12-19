/**
 * Step 47 (Elliott: "the player [should] be able to see a sort of spectral preview of what the resulting change in land
 * would be as they hover over where to cast"): a ghostly see-through surface of the land as a land spell will leave it,
 * drawn while the spell is being aimed. Turquoise where the ground will rise, paler where it will be cut away, a faint
 * grid of the land's own cells on it; the parts that will lie inside today's hills show faintly through them.
 *
 * Reusable by any land spell: give it the rules' own shape (Spells.shape: the points and their heights after) and the
 * ground's heights now. Level Ground and Land Bridge (Rising Path) use it; Sea's Hunger (step 60) adds the ghost of
 * the new water line: a pale blue sheet at sea level over the land that will lie under it, its rim brightest. Graphics only.
 */
import * as THREE from 'three/webgpu';
import * as tsl from 'three/tsl';
import { R } from './terrainMath';
import { pointIndex, SPHERE_UNITS } from '../sim/cube';
import { GRID_N } from '../sim/planetConstants';

const MAX_TRI = 6000;
const LIFT = 0.08;
const RISE = new THREE.Color(0.3, 1.0, 0.86);
const CUT = new THREE.Color(0.75, 0.95, 1.0);
/** Step 60 (Sea's Hunger): the ghost of the new water, flat at sea level over every cell the land sinks under it. */
const WATER = new THREE.Color(0.25, 0.55, 1.0);

/** What it needs of the rules' point graph. */
export interface PreviewGraph {
  readonly pos: Int32Array;
  readonly face: Uint8Array;
  readonly idx: Int32Array;
  readonly idOf: Int32Array[];
}

export class LandPreview {
  readonly group = new THREE.Group();
  private readonly pos = new Float32Array(MAX_TRI * 9);
  private readonly col = new Float32Array(MAX_TRI * 12);
  private readonly uv = new Float32Array(MAX_TRI * 6);
  private readonly geo = new THREE.BufferGeometry();
  private readonly time = tsl.uniform(0);
  /** For the tools: triangles shown. */
  tris = 0;

  constructor() {
    const g = this.geo;
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    // The cell lines: brightest along each cell's edges, a soft fill between; a slow shimmer runs over it.
    const uvn = tsl.uv();
    const edge = tsl.min(tsl.min(uvn.x, uvn.y), tsl.min(tsl.float(1).sub(uvn.x), tsl.float(1).sub(uvn.y)));
    const line = tsl.float(1).sub(tsl.smoothstep(tsl.float(0), tsl.float(0.08), edge));
    const shimmer = tsl.sin(this.time.mul(2.2).add(uvn.x.mul(1.7)).add(uvn.y.mul(2.3))).mul(0.15).add(0.85);
    const a = tsl.attribute('color', 'vec4');
    const make = (xray: boolean): THREE.Mesh => {
      const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: !xray, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
      const k = xray ? 0.22 : 1;
      m.colorNode = a.rgb.mul(a.a).mul(line.mul(0.9).add(0.22)).mul(shimmer).mul(k);
      m.name = xray ? 'land-preview-xray' : 'land-preview';
      const mesh = new THREE.Mesh(g, m);
      mesh.frustumCulled = false;
      mesh.renderOrder = xray ? 6 : 5;
      return mesh;
    };
    this.group.add(make(false), make(true));
    this.group.name = 'land-preview';
    this.group.visible = false;
  }

  hide(): void {
    this.group.visible = false;
  }

  /** Per frame while shown: the shimmer's clock. */
  tick(dt: number): void {
    this.time.value += dt;
  }

  /**
   * Shows the land after a spell: `pts` its points with heights `h1` (cm; the rules' shape), `H` the ground's height now
   * (cm) for the points round them. Every cell with a moving corner is drawn.
   */
  show(g: PreviewGraph, pts: readonly number[], h1: readonly number[], H: (p: number) => number, strength = 1, water = false): void {
    const after = new Map<number, number>();
    pts.forEach((p, k) => after.set(p, h1[k]));
    const N = GRID_N;
    const cells = new Set<number>();
    for (const p of pts) {
      const f = g.face[p], ix = g.idx[p] % (N + 1), jx = Math.trunc(g.idx[p] / (N + 1));
      for (const [di, dj] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) {
        const i = ix + di, j = jx + dj;
        if (i < 0 || j < 0 || i >= N || j >= N) continue;
        cells.add(f * (N + 1) * (N + 1) + pointIndex(i, j));
      }
    }
    const v = new THREE.Vector3();
    let n = 0;
    const put = (p: number, u: number, w: number): void => {
      const h = after.get(p) ?? H(p);
      const dh = h - H(p);
      v.set(g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]).divideScalar(SPHERE_UNITS).normalize().multiplyScalar(R + h / 100 + LIFT);
      this.pos[n * 3] = v.x; this.pos[n * 3 + 1] = v.y; this.pos[n * 3 + 2] = v.z;
      const c = dh >= 0 ? RISE : CUT;
      // Strongest where the ground changes most; the unchanged edge fades out.
      const k = strength * Math.min(1, 0.12 + Math.abs(dh) / 120);
      this.col[n * 4] = c.r; this.col[n * 4 + 1] = c.g; this.col[n * 4 + 2] = c.b; this.col[n * 4 + 3] = after.has(p) ? k : 0;
      this.uv[n * 2] = u; this.uv[n * 2 + 1] = w;
      n++;
    };
    for (const key of cells) {
      if (n / 3 + 2 > MAX_TRI) break;
      const f = Math.trunc(key / ((N + 1) * (N + 1))), q = key % ((N + 1) * (N + 1));
      const i = q % (N + 1), j = Math.trunc(q / (N + 1));
      const ids = g.idOf[f];
      const a = ids[pointIndex(i, j)], b = ids[pointIndex(i + 1, j)], c = ids[pointIndex(i, j + 1)], d = ids[pointIndex(i + 1, j + 1)];
      put(a, 0, 0); put(b, 1, 0); put(d, 1, 1);
      put(a, 0, 0); put(d, 1, 1); put(c, 0, 1);
    }
    // Step 60: the new water: every cell with a corner sinking under the sea that is dry land today gets a flat sheet
    // at sea level (the cell lines show it as a grid of water), brighter where the land falls deepest.
    if (water) {
      const sheet = (p: number, u: number, w: number, k: number): void => {
        v.set(g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]).divideScalar(SPHERE_UNITS).normalize().multiplyScalar(R + LIFT * 2);
        this.pos[n * 3] = v.x; this.pos[n * 3 + 1] = v.y; this.pos[n * 3 + 2] = v.z;
        this.col[n * 4] = WATER.r; this.col[n * 4 + 1] = WATER.g; this.col[n * 4 + 2] = WATER.b; this.col[n * 4 + 3] = k;
        this.uv[n * 2] = u; this.uv[n * 2 + 1] = w;
        n++;
      };
      const deep = (p: number): number => {
        const h = after.get(p) ?? H(p);
        return h < 0 && H(p) >= 0 ? strength * Math.min(0.9, 0.35 + -h / 600) : 0;
      };
      for (const key of cells) {
        if (n / 3 + 2 > MAX_TRI) break;
        const f = Math.trunc(key / ((N + 1) * (N + 1))), q = key % ((N + 1) * (N + 1));
        const i = q % (N + 1), j = Math.trunc(q / (N + 1));
        const ids = g.idOf[f];
        const a = ids[pointIndex(i, j)], b = ids[pointIndex(i + 1, j)], c = ids[pointIndex(i, j + 1)], d = ids[pointIndex(i + 1, j + 1)];
        if (!(deep(a) || deep(b) || deep(c) || deep(d))) continue;
        sheet(a, 0, 0, deep(a)); sheet(b, 1, 0, deep(b)); sheet(d, 1, 1, deep(d));
        sheet(a, 0, 0, deep(a)); sheet(d, 1, 1, deep(d)); sheet(c, 0, 1, deep(c));
      }
    }
    this.tris = n / 3;
    this.geo.setDrawRange(0, n);
    for (const k of ['position', 'color', 'uv']) (this.geo.getAttribute(k) as THREE.BufferAttribute).needsUpdate = true;
    this.group.visible = n > 0;
  }
}
