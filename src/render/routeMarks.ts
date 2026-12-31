/**
 * What shows a trade route is more than a path: a line of tall poles down one side of it, joined by a sagging rope hung
 * with small cloths in the dye of the tribe that walks it (step 270, Elliott's choice). They stand along the lines the
 * worn trail follows (trails.ts), as far as the player has seen it, and never in water: there the rope leaves a gap.
 */
import * as THREE from 'three/webgpu';
import { instanceIndex, normalLocal, positionGeometry, positionLocal, sin } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TRIBE_DYES } from './buildings';
import { seaTime } from './sea';
import { R } from './terrainMath';

/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
type N = any;
export interface RouteLine { line: readonly (readonly [number, number, number])[]; depth: ArrayLike<number>; village: number; seed: number }
/** A pole: `n` counts along the route, so that a rope hangs only between neighbours. */
export interface RoutePole { dir: [number, number, number]; along: [number, number, number]; n: number; turn: number; tribe: number }

const OFF_M = 2.3, GAP_M = 8.5;
/** Where the rope is tied (m over the ground), how far it sags, and its cloths and pieces between two poles. */
const TIED_M = 2.72, SAG_M = 0.75, CLOTHS = 12, PIECES = 10;
const rnd = (x: number): number => { const s = Math.sin(x * 12.9898 + 4.1) * 43758.5453; return s - Math.floor(s); };

/** Where the poles of a route stand (pure; tested). `ends`: metres left free at both ends (the Storehouses). */
export function routePoles(l: RouteLine, ends = 11): RoutePole[] {
  const out: RoutePole[] = [], at = [0];
  for (let k = 1; k < l.line.length; k++) at.push(at[k - 1] + Math.hypot(...[0, 1, 2].map((c) => l.line[k][c] - l.line[k - 1][c])) * R);
  const free = at[at.length - 1] - 2 * ends, side = l.seed < 0.5 ? 1 : -1;
  if (free <= 0) return out;
  const gaps = Math.max(1, Math.round(free / GAP_M));
  for (let n = 0, k = 1; n <= gaps; n++) {
    const s = ends + (free * n) / gaps;
    while (k < at.length - 1 && at[k] < s) k++;
    if (!l.depth[k - 1]) continue;
    const a = l.line[k - 1], b = l.line[k], t = (s - at[k - 1]) / Math.max(1e-6, at[k] - at[k - 1]);
    const p = [0, 1, 2].map((c) => a[c] + (b[c] - a[c]) * t), f = [0, 1, 2].map((c) => b[c] - a[c]), fl = Math.hypot(...f) || 1;
    const across = [p[1] * f[2] - p[2] * f[1], p[2] * f[0] - p[0] * f[2], p[0] * f[1] - p[1] * f[0]].map((c) => c / fl);
    const q = p.map((c, i) => c + (across[i] * side * OFF_M) / R), ql = Math.hypot(...q);
    out.push({ dir: q.map((c) => c / ql) as [number, number, number], along: f.map((c) => c / fl) as [number, number, number], n, turn: rnd(n * 1.7 + l.seed) * 6.28, tribe: l.village % 4 });
  }
  return out;
}

const POLE_CAP = 900, ROPE_CAP = POLE_CAP * PIECES, CLOTH_CAP = POLE_CAP * CLOTHS;

export class RouteMarkView {
  readonly group = new THREE.Group();
  private readonly poles: THREE.InstancedMesh;
  private readonly flags: THREE.InstancedMesh;
  private readonly ropes: THREE.InstancedMesh;
  private readonly cloths: THREE.InstancedMesh;
  private key = '';
  stats = { poles: 0, cloths: 0 };

  /** `taken`: a building or its yard stands there: no pole. */
  constructor(private readonly ground: (x: number, y: number, z: number) => number, private readonly taken: (dir: readonly number[]) => boolean = () => false) {
    this.group.name = 'route-marks';
    const plain = (c: THREE.Color): THREE.MeshStandardNodeMaterial => new THREE.MeshStandardNodeMaterial({ color: c, roughness: 0.92, metalness: 0 });
    // A pole a little crooked, its rope wound round it twice.
    const pole = new THREE.CylinderGeometry(0.055, 0.095, 3.55, 8, 5), P = pole.attributes.position as THREE.BufferAttribute;
    pole.translate(0, 1.375, 0);
    for (let k = 0; k < P.count; k++) { const y = P.getY(k); P.setXYZ(k, P.getX(k) + 0.045 * Math.sin(y * 1.9), y, P.getZ(k) + 0.03 * Math.sin(y * 2.7 + 1)); }
    const wind = [0.9, TIED_M - 0.05].map((y) => new THREE.CylinderGeometry(0.105, 0.105, 0.2, 8).translate(0.045 * Math.sin(y * 1.9), y, 0));
    const tint = (g: THREE.BufferGeometry, r: number, gr: number, b: number): THREE.BufferGeometry => { const c = new Float32Array(g.attributes.position.count * 3); for (let k = 0; k < c.length; k += 3) c.set([r, gr, b], k); return g.setAttribute('color', new THREE.BufferAttribute(c, 3)); };
    const wood = plain(new THREE.Color(1, 1, 1));
    wood.vertexColors = true;
    this.poles = new THREE.InstancedMesh(mergeGeometries([tint(pole, 0.2, 0.125, 0.07), ...wind.map((g) => tint(g, 0.4, 0.29, 0.15))])!, wood, POLE_CAP);
    // A piece of rope, one long, laid from one point to the next.
    this.ropes = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.026, 0.026, 1, 5, 1, true), plain(new THREE.Color(0.33, 0.24, 0.13)), ROPE_CAP);
    // A small cloth cut to a point, and the longer one at each pole's head; both stir in the wind.
    const cut = (w: number, drop: number): THREE.BufferGeometry => {
      const g = new THREE.BufferGeometry(), h = w / 2;
      g.setAttribute('position', new THREE.Float32BufferAttribute([-h, 0, 0, h, 0, 0, h * 0.57, -drop / 2, 0.06, -h * 0.57, -drop / 2, 0.06, 0, -drop, 0.02], 3));
      g.setIndex([0, 3, 2, 0, 2, 1, 3, 4, 2]);
      g.computeVertexNormals();
      return g;
    };
    const cloth = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
    // (positionLocal and normalLocal have the piece's own place in them already; only positionGeometry is the bare shape.)
    cloth.positionNode = positionLocal.add((normalLocal as N).mul((positionGeometry as N).y).mul((sin as N)((seaTime as N).mul(2.1).add((instanceIndex as N).toFloat().mul(2.2)))).mul(0.22));
    this.cloths = new THREE.InstancedMesh(cut(0.42, 0.72), cloth, CLOTH_CAP);
    this.flags = new THREE.InstancedMesh(cut(0.8, 0.95).translate(0.42, 3.02, 0), plain(new THREE.Color(1, 1, 1)), POLE_CAP);
    (this.flags.material as THREE.Material).side = THREE.DoubleSide;
    for (const [m, name] of [[this.poles, 'route-poles'], [this.flags, 'route-flags'], [this.ropes, 'route-ropes'], [this.cloths, 'route-cloths']] as const) {
      m.name = name;
      m.count = 0;
      m.frustumCulled = false;
      m.receiveShadow = true;
      m.castShadow = m !== this.ropes;
      this.group.add(m);
    }
    this.cloths.setColorAt(0, new THREE.Color(1, 1, 1));
    this.flags.setColorAt(0, new THREE.Color(1, 1, 1));
  }

  /** Lays them out again when what is drawn of the routes, or the ground (`version`), has changed. */
  update(lines: readonly RouteLine[], version: string): void {
    const key = `${version}|${lines.map((l) => `${l.seed}:${Array.from(l.depth, (d) => (d ? 1 : 0)).join('')}`).join()}`;
    if (key === this.key) return;
    this.key = key;
    let np = 0, nr = 0, nc = 0;
    const m = new THREE.Matrix4(), spin = new THREE.Matrix4(), up = new THREE.Vector3(), x = new THREE.Vector3(), z = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    const q = new THREE.Quaternion(), mid = new THREE.Vector3(), step = new THREE.Vector3(), col = new THREE.Color();
    for (const l of lines) {
      const dye = new THREE.Color(TRIBE_DYES[l.village % 4]), bone = new THREE.Color('#e4cfa2');
      const dyes = [dye.clone().multiplyScalar(0.9), bone, dye.clone().multiplyScalar(0.45), dye.clone().lerp(bone, 0.45)];
      let was: { n: number; top: THREE.Vector3 } | null = null;
      for (const r of routePoles(l)) {
        const h = this.ground(...r.dir);
        if (h < 0.12 || np >= POLE_CAP || this.taken(r.dir)) { was = null; continue; }
        up.set(...r.dir);
        z.set(...r.along).addScaledVector(up, -z.dot(up)).normalize();
        x.crossVectors(up, z);
        m.makeBasis(x, up, z).setPosition(mid.copy(up).multiplyScalar(R + h - 0.1)).multiply(spin.makeRotationY((r.turn - 3.1) * 0.12));
        this.poles.setMatrixAt(np, m);
        this.flags.setColorAt(np, dyes[0]);
        this.flags.setMatrixAt(np++, m);
        const top = up.clone().multiplyScalar(R + h - 0.1 + TIED_M);
        if (was && was.n === r.n - 1) {
          const from = was.top, on = (t: number): THREE.Vector3 => { const p = from.clone().lerp(top, t); return p.setLength(p.length() - SAG_M * 4 * t * (1 - t)); };
          let a = from;
          for (let k = 1; k <= PIECES; k++) {
            const b = on(k / PIECES);
            step.copy(b).sub(a);
            const long = step.length();
            this.ropes.setMatrixAt(nr++, m.compose(mid.copy(a).add(b).multiplyScalar(0.5), q.setFromUnitVectors(Y, step.divideScalar(long)), new THREE.Vector3(1, long * 1.02, 1)));
            a = b;
          }
          const way = top.clone().sub(from).normalize();
          for (let k = 1; k <= CLOTHS; k++) {
            const p = on(k / (CLOTHS + 1)), u = p.clone().normalize(), w = way.clone().addScaledVector(u, -way.dot(u)).normalize();
            this.cloths.setMatrixAt(nc, m.makeBasis(w, u, z.crossVectors(w, u)).scale(one).setPosition(p));
            this.cloths.setColorAt(nc++, col.copy(dyes[(k * 3 + r.n) % 4]));
          }
        }
        was = { n: r.n, top };
      }
    }
    this.poles.count = this.flags.count = np;
    this.ropes.count = nr;
    this.cloths.count = nc;
    for (const o of [this.poles, this.flags, this.ropes, this.cloths]) {
      o.visible = o.count > 0;
      o.instanceMatrix.needsUpdate = true;
      if (o.instanceColor) o.instanceColor.needsUpdate = true;
    }
    this.stats = { poles: np, cloths: nc };
  }
}
