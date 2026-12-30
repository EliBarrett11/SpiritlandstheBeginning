/**
 * What shows a trade route is more than a path: stones along both its edges, and every so often a post with the cloth of
 * the tribe that walks it. They stand along the lines the worn trail follows (trails.ts), as far as the player has seen it,
 * and never in water.
 */
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TRIBE_DYES } from './buildings';
import { R } from './terrainMath';

export interface RouteLine { line: readonly (readonly [number, number, number])[]; depth: ArrayLike<number>; village: number; seed: number }
export interface RouteMark { kind: 'stone' | 'post'; dir: [number, number, number]; along: [number, number, number]; size: number; turn: number; tribe: number }

const EDGE_M = 1.75, STONES_M = 1.9, POSTS_M = 17;
const rnd = (x: number): number => { const s = Math.sin(x * 12.9898 + 4.1) * 43758.5453; return s - Math.floor(s); };

/** Where the stones and posts of a route stand (pure; tested). `ends`: metres left free at both ends (the Storehouses). */
export function routeMarks(l: RouteLine, ends = 11): RouteMark[] {
  const out: RouteMark[] = [], at = [0];
  for (let k = 1; k < l.line.length; k++) at.push(at[k - 1] + Math.hypot(...[0, 1, 2].map((c) => l.line[k][c] - l.line[k - 1][c])) * R);
  const long = at[at.length - 1];
  let k = 1;
  const put = (kind: 'stone' | 'post', s: number, side: number, off: number, n: number): void => {
    while (k < at.length - 1 && at[k] < s) k++;
    while (k > 1 && at[k - 1] > s) k--;
    if (!l.depth[k - 1]) return;
    const a = l.line[k - 1], b = l.line[k], t = (s - at[k - 1]) / Math.max(1e-6, at[k] - at[k - 1]);
    const p = [0, 1, 2].map((c) => a[c] + (b[c] - a[c]) * t), f = [0, 1, 2].map((c) => b[c] - a[c]), fl = Math.hypot(...f) || 1;
    const across = [p[1] * f[2] - p[2] * f[1], p[2] * f[0] - p[0] * f[2], p[0] * f[1] - p[1] * f[0]].map((c) => c / fl);
    const q = p.map((c, i) => c + (across[i] * side * off) / R), ql = Math.hypot(...q);
    out.push({ kind, dir: q.map((c) => c / ql) as [number, number, number], along: f.map((c) => c / fl) as [number, number, number], size: 0.75 + 0.6 * rnd(n + l.seed * 91), turn: rnd(n * 1.7 + l.seed) * 6.28, tribe: l.village % 4 });
  };
  for (let s = ends, n = 0; s < long - ends; s += STONES_M, n++)
    for (const side of [-1, 1]) if (rnd(n * 2 + side + l.seed * 37) > 0.22) put('stone', s + rnd(n + side * 5) * 1.1, side, EDGE_M + 0.35 * rnd(n * 3 + side), n * 2 + side);
  const posts = Math.max(0, Math.round((long - 2 * ends) / POSTS_M));
  for (let n = 0; n <= posts && long > 2 * ends; n++) put('post', ends + ((long - 2 * ends) * (n + 0.02)) / (posts + 0.04), n % 2 ? 1 : -1, EDGE_M + 0.75, 1000 + n);
  return out;
}

const STONE_CAP = 6000, POST_CAP = 700;

export class RouteMarkView {
  readonly group = new THREE.Group();
  private readonly stones: THREE.InstancedMesh;
  private readonly posts: THREE.InstancedMesh;
  private readonly cloths: THREE.InstancedMesh;
  private key = '';
  stats = { stones: 0, posts: 0 };

  constructor(private readonly ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'route-marks';
    const g = new THREE.IcosahedronGeometry(0.2, 1), P = g.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < P.count; k++) {
      const x = P.getX(k), y = P.getY(k), z = P.getZ(k), n = 1 + 0.3 * (rnd(Math.round(x * 90) + Math.round(y * 90) * 3 + Math.round(z * 90) * 7) - 0.5);
      P.setXYZ(k, x * n * 1.2, y * n * 0.72, z * n);
    }
    g.computeVertexNormals();
    this.stones = new THREE.InstancedMesh(g, new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 }), STONE_CAP);
    const pole = new THREE.CylinderGeometry(0.035, 0.055, 2.5, 6), bar = new THREE.CylinderGeometry(0.022, 0.022, 0.72, 5);
    pole.translate(0, 1.1, 0);
    bar.rotateZ(Math.PI / 2);
    bar.translate(0.27, 2.18, 0);
    this.posts = new THREE.InstancedMesh(mergeGeometries([pole, bar])!, new THREE.MeshStandardNodeMaterial({ color: new THREE.Color(0.2, 0.13, 0.07), roughness: 0.9, metalness: 0 }), POST_CAP);
    // A long cloth, cut to a point.
    const c = new THREE.PlaneGeometry(0.52, 1.15, 4, 6), Q = c.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < Q.count; k++) {
      const x = Q.getX(k), y = Q.getY(k), v = (0.575 - y) / 1.15;
      Q.setXYZ(k, x * (1 - 0.12 * v), y - (v > 0.7 ? (0.26 - Math.abs(x)) * ((v - 0.7) / 0.3) * 0.75 : 0), 0.05 * Math.sin(v * 5 + x * 6) * v);
    }
    c.translate(0.32, 1.59, 0);
    c.computeVertexNormals();
    this.cloths = new THREE.InstancedMesh(c, new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0, side: THREE.DoubleSide }), POST_CAP);
    for (const [m, name] of [[this.stones, 'route-stones'], [this.posts, 'route-posts'], [this.cloths, 'route-cloths']] as const) {
      m.name = name;
      m.count = 0;
      m.frustumCulled = false;
      m.receiveShadow = true;
      m.castShadow = m !== this.stones;
      this.group.add(m);
    }
    const none = new THREE.Color(1, 1, 1);
    this.stones.setColorAt(0, none);
    this.cloths.setColorAt(0, none);
  }

  /** Lays them out again when what is drawn of the routes, or the ground (`version`), has changed. */
  update(lines: readonly RouteLine[], version: string): void {
    const key = `${version}|${lines.map((l) => `${l.seed}:${Array.from(l.depth, (d) => (d ? 1 : 0)).join('')}`).join()}`;
    if (key === this.key) return;
    this.key = key;
    let ns = 0, np = 0;
    const m = new THREE.Matrix4(), up = new THREE.Vector3(), z = new THREE.Vector3(), x = new THREE.Vector3(), col = new THREE.Color(), spin = new THREE.Matrix4();
    for (const l of lines)
      for (const r of routeMarks(l)) {
        const h = this.ground(...r.dir);
        if (h < 0.12) continue;
        up.set(...r.dir);
        z.set(...r.along).addScaledVector(up, -z.dot(up)).normalize();
        x.crossVectors(up, z);
        m.makeBasis(x, up, z).setPosition(up.clone().multiplyScalar(R + h - (r.kind === 'stone' ? 0.03 : 0.1)));
        if (r.kind === 'stone') {
          if (ns >= STONE_CAP) continue;
          m.multiply(spin.makeRotationY(r.turn)).scale(up.setScalar(r.size));
          const g = 0.2 + 0.14 * rnd(r.turn * 9);
          this.stones.setColorAt(ns, col.setRGB(g, g * 0.96, g * 0.88));
          this.stones.setMatrixAt(ns++, m);
        } else if (np < POST_CAP) {
          m.multiply(spin.makeRotationY((r.turn - 3.1) * 0.12));
          this.posts.setMatrixAt(np, m);
          this.cloths.setColorAt(np, col.set(TRIBE_DYES[r.tribe]).multiplyScalar(0.8));
          this.cloths.setMatrixAt(np++, m);
        }
      }
    this.stones.count = ns;
    this.posts.count = this.cloths.count = np;
    for (const q of [this.stones, this.posts, this.cloths]) {
      q.visible = q.count > 0;
      q.instanceMatrix.needsUpdate = true;
      if (q.instanceColor) q.instanceColor.needsUpdate = true;
    }
    this.stats = { stones: ns, posts: np };
  }
}
