/**
 * Step 182 (Elliott): the line round the tree or grove under the cursor. Leaves are cards full of holes, so a line round
 * their own pixels would be a scribble; instead the crown is drawn as a cloud of balls, one or a few to a leaf card, and
 * the trunk as it is, into the outline mask only (post.ts): nothing of it is seen but the line round the whole.
 */
import * as THREE from 'three/webgpu';
import { float, vec3 } from 'three/tsl';
import { outlineMask } from './post';
import { R } from './terrainMath';
import { CUTOUT_LAYER, type TreeView } from './trees';
import type { Heap } from '../sim/food';

/** Balls: x, y, z, radius, one after another. */
export type Balls = readonly number[];

/**
 * The balls that fill one leaf card, from its corners (low left, low right, top left, top right). `wide`: how much of a
 * card's width its leaves fill (a bush stands in the middle of its card with bare corners).
 */
export function cardBalls(p: readonly (readonly number[])[], out: number[], wide = 1): void {
  const w = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]);
  const h = Math.hypot(p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]);
  const short = Math.min(w, h);
  // (Trees without leaves carry one tiny card under the ground.)
  if (short < 0.05) return;
  const n = Math.min(4, Math.max(1, Math.round(Math.max(w, h) / short)));
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n, u = w > h ? 0.5 + (t - 0.5) * wide : 0.5, v = w > h ? 0.5 : t;
    for (let c = 0; c < 3; c++) out.push(p[0][c] + (p[1][c] - p[0][c]) * u + (p[2][c] - p[0][c]) * v);
    out.push(short * 0.38);
  }
}

/** The balls of a list of leaf cards (four corners each, as treeShapes.ts writes them) that `keep` lets through. */
export function leafBalls(positions: ArrayLike<number>, keep: (x: number, y: number, z: number) => boolean = () => true): number[] {
  const out: number[] = [];
  for (let o = 0; o + 11 < positions.length; o += 12) {
    const c = [0, 3, 6, 9].map((k) => [positions[o + k], positions[o + k + 1], positions[o + k + 2]]);
    const mid = [0, 1, 2].map((k) => (c[0][k] + c[1][k] + c[2][k] + c[3][k]) / 4);
    if (keep(mid[0], mid[1], mid[2])) cardBalls(c, out);
  }
  return out;
}

export interface HoverTarget {
  /** Built again only when this changes. */
  key: string;
  /** Where its shapes stand in the world. */
  m: THREE.Matrix4;
  balls: () => Balls;
  trunk: () => THREE.BufferGeometry | null;
}

const CAP = 1500;

export class HoverShape {
  readonly group = new THREE.Group();
  private readonly balls: THREE.InstancedMesh;
  private readonly trunk: THREE.Mesh;
  private readonly none: THREE.BufferGeometry;
  private key = '';

  constructor() {
    const mat = new THREE.MeshBasicNodeMaterial();
    mat.name = 'hover-shape';
    mat.colorNode = vec3(0);
    mat.opacityNode = float(0);
    mat.transparent = true;
    mat.depthTest = false;
    mat.depthWrite = false;
    mat.fog = false;
    mat.mrtNode = outlineMask(float(1));
    this.none = new THREE.BufferGeometry();
    this.none.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3));
    this.none.setIndex([0, 1, 2]);
    this.trunk = new THREE.Mesh(this.none, mat);
    this.balls = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), mat, CAP);
    this.balls.count = 1;
    this.balls.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0));
    this.group.name = 'hover-shape';
    this.group.matrixAutoUpdate = false;
    for (const o of [this.trunk, this.balls]) {
      o.name = 'hover-shape';
      o.frustumCulled = false;
      // Not in the depth prepass (layer 0): it would hide the ground behind it from the fog and the shading.
      o.layers.set(CUTOUT_LAYER);
      this.group.add(o);
    }
    this.group.visible = false;
  }

  show(t: HoverTarget | null): void {
    this.group.visible = !!t;
    if (!t) return;
    this.group.matrix.copy(t.m);
    this.group.matrixWorldNeedsUpdate = true;
    if (t.key === this.key) return;
    this.key = t.key;
    if (this.trunk.geometry !== this.none) this.trunk.geometry.dispose();
    this.trunk.geometry = t.trunk() ?? this.none;
    const b = t.balls(), m = new THREE.Matrix4();
    // (More than there is room for: every second or third of them, a little larger.)
    const step = Math.max(1, Math.ceil(b.length / 4 / CAP)), grow = Math.cbrt(step);
    let n = 0;
    for (let k = 0; k < b.length / 4; k += step) {
      const o = k * 4, r = b[o + 3] * grow;
      this.balls.setMatrixAt(n++, m.makeScale(r, r, r).setPosition(b[o], b[o + 1], b[o + 2]));
    }
    this.balls.count = n;
    this.balls.instanceMatrix.needsUpdate = true;
  }
}

/** A tree standing, falling or lying: its trunk above the cut and the leaves it still has. */
export function treeTarget(trees: TreeView, k: number): HoverTarget | null {
  const d = trees.drawnOf(k);
  if (!d) return null;
  const { shape, m, spec } = d;
  const clip = spec?.clip ?? 0, trimY = spec?.trimY ?? 1e4;
  const cos = Math.cos(spec?.trimA ?? 0), sin = Math.sin(spec?.trimA ?? 0);
  return {
    key: `t${k}:${clip.toFixed(1)}:${Math.min(99, trimY).toFixed(0)}`,
    m,
    // (The same cuts as the tree's own shader makes: trees.ts, specKeep.)
    balls: () => leafBalls(shape.leaves.positions, spec ? (x, y, z) => (!clip || y > clip) && !(x * cos + z * sin > 0.3 && y > trimY) : undefined),
    trunk: () => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(shape.bark.positions, 3));
      const all = shape.bark.index, y = (v: number): number => shape.bark.positions[v * 3 + 1];
      const idx: number[] = [];
      for (let q = 0; q < all.length; q += 3) if (!clip || (y(all[q]) > clip && y(all[q + 1]) > clip && y(all[q + 2]) > clip)) idx.push(all[q], all[q + 1], all[q + 2]);
      if (!idx.length) return null;
      g.setIndex(idx);
      return g;
    },
  };
}

/** The logs of goods lying on the ground (their baskets: heapView.ts): one line round where they lie. Null: it has none. */
export function logsTarget(h: Heap, logs: readonly { id: number; p: readonly number[] }[], ground: (x: number, y: number, z: number) => number): HoverTarget | null {
  const lying = logs.filter((g) => h.logs.includes(g.id));
  if (!lying.length) return null;
  return {
    key: `k${h.id}:${lying.map((g) => g.id).join()}`,
    m: new THREE.Matrix4(),
    balls: () => lying.flatMap((g) => {
      const l = Math.hypot(g.p[0], g.p[1], g.p[2]), x = g.p[0] / l, y = g.p[1] / l, z = g.p[2] / l;
      const r = R + ground(x, y, z) + 0.12;
      return [x * r, y * r, z * r, 0.5];
    }),
    trunk: () => null,
  };
}
