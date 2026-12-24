import * as THREE from 'three/webgpu';
import { KeptTextureLoader } from './keptTexture';
import { Fn, attribute, cameraPosition, cameraViewMatrix, cos, cross, float, floor, fract, length, mix, mod, normalize, output, positionGeometry, positionWorld, select, sin, smoothstep, texture, varying, vec2, vec3, vec4 } from 'three/tsl';
import { CUTOUT_LAYER } from './trees';
import { cardFog } from './fogTint';
import { seaTime } from './sea';
import { R, cubeToDir } from './terrainMath';
import { GRID_N } from '../sim/planetConstants';
import { COPPERBEECH, EMBERWOOD, GOLDENOAK, type TreeList } from '../sim/trees';
import type { Terrain } from '../sim';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;

/** Falling leaves per tree, and the most drawn at once (falling, floating). */
const PER_TREE = 5;
const ELDER_LEAVES = 90;
const MAX_FALL = 1400;
const MAX_FLOAT = 700;
/** Trees further than this from the camera drop none; leaves shrink away over the last stretch (m). */
const NEAR_M = 85;
/** The rows of the leaf sheet (public/textures/loose-leaves.png) each tree sheds: scarlet, gold, copper; the last row is mixed. */
const ROW: Record<number, number> = { [EMBERWOOD]: 0, [GOLDENOAK]: 1, [COPPERBEECH]: 2 };

const hash = (n: number): number => {
  const s = Math.sin(n * 12.9898 + 4.1414) * 43758.5453;
  return s - Math.floor(s);
};

let sheet: THREE.Texture | null = null;
/** The sheet of loose leaves (4 by 4), loaded once. */
export function leafSheet(): THREE.Texture {
  if (sheet) return sheet;
  sheet = new KeptTextureLoader().load(`${import.meta.env.BASE_URL}textures/loose-leaves.png`);
  sheet.colorSpace = THREE.SRGBColorSpace;
  sheet.anisotropy = 4;
  return sheet;
}

/**
 * Step 94: Emberleaf's loose leaves (look only). Leaves let go of the autumn trees one by one, rock and turn on their
 * way down, lie a moment on the ground and are gone; others ride the amber streams downstream and drift on the pools.
 * Each is one card; where it goes is worked out once when it comes near the camera, and the graphics card moves it.
 */
export class LeafFallView {
  readonly group = new THREE.Group();
  /** Tools: leaves drawn now. */
  counts = { fall: 0, float: 0 };
  private readonly trees: number[] = [];
  private readonly dirs: Float32Array;
  /** Floating leaves, worked out at the start: way in, middle, way out (xyz each), then cell, size, phase, rate. */
  private readonly floats: number[][] = [];
  private readonly mesh: THREE.Mesh | null = null;
  private readonly attrs: THREE.InstancedBufferAttribute[] = [];
  private readonly last = new THREE.Vector3(1e9, 0, 0);
  private wait = 0;

  constructor(
    private readonly list: TreeList,
    terrain: Terrain,
    private readonly ground: (x: number, y: number, z: number) => number,
    private readonly standing: (tree: number) => boolean,
    on: boolean,
    isEmber: (face: number, i: number, j: number) => boolean,
  ) {
    this.group.name = 'leaf-fall';
    if (on) for (let t = 0; t < list.count; t++) if (ROW[list.species[t]] !== undefined) this.trees.push(t);
    this.dirs = new Float32Array(this.trees.length * 3);
    if (!on) return;
    const v = [0, 0, 0];
    this.trees.forEach((t, n) => {
      cubeToDir(list.face[t], list.i[t], list.j[t], v);
      const l = Math.hypot(v[0], v[1], v[2]);
      this.dirs.set([v[0] / l, v[1] / l, v[2] / l], n * 3);
    });
    this.placeFloating(terrain, isEmber);

    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
    g.setIndex([0, 1, 2, 2, 1, 3]);
    for (const [name, size] of [['lA', 3], ['lM', 3], ['lB', 3], ['lC', 4]] as const) {
      const a = new THREE.InstancedBufferAttribute(new Float32Array((MAX_FALL + MAX_FLOAT) * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      this.attrs.push(a);
    }
    g.instanceCount = 0;
    const mesh = new THREE.Mesh(g, this.material());
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.layers.set(CUTOUT_LAYER);
    mesh.name = 'leaf-fall';
    this.mesh = mesh;
    this.group.add(mesh);
  }

  /** Leaves on the water: short stretches down each stream (clear of the falls) and slow drifts on the pools. */
  private placeFloating(terrain: Terrain, isEmber: (face: number, i: number, j: number) => boolean): void {
    const S = GRID_N + 1;
    const p = [0, 0, 0];
    const at = (f: number, i: number, j: number, cm: number): number[] => {
      cubeToDir(f, i, j, p);
      const k = (R + cm / 100 + 0.03) / Math.hypot(p[0], p[1], p[2]);
      return [p[0] * k, p[1] * k, p[2] * k];
    };
    let n = 0;
    for (const r of terrain.rivers) {
      const L = r.path.length;
      for (let s = 0; s + 3 < L; s++) {
        const a = r.path[s];
        if (!isEmber(r.face, a % S, Math.floor(a / S))) continue;
        // (Not over a fall or a steep run.)
        if (r.surface[s] - r.surface[s + 3] > 60) continue;
        for (let q = 0; q < 4; q++, n++) {
          const side = (hash(n * 3.1) - 0.5) * 1.1 * r.halfW, f0 = hash(n * 7.7);
          const way: number[] = [];
          for (const d of [0, 1, 2]) {
            const u = Math.min(L - 1.001, s + f0 + d), i0 = Math.floor(u), fr = u - i0;
            const A = r.path[i0], B = r.path[i0 + 1];
            const ax = A % S, ay = Math.floor(A / S), bx = B % S, by = Math.floor(B / S);
            const dl = Math.hypot(bx - ax, by - ay) || 1;
            way.push(...at(r.face, ax + (bx - ax) * fr - ((by - ay) / dl) * side, ay + (by - ay) * fr + ((bx - ax) / dl) * side, r.surface[i0] + (r.surface[i0 + 1] - r.surface[i0]) * fr));
          }
          const cell = hash(n * 5.3) < 0.3 ? 12 + Math.floor(hash(n * 9.1) * 4) : Math.floor(hash(n * 9.1) * 12);
          this.floats.push([...way, 16 + cell, 0.16 + 0.12 * hash(n * 2.3), hash(n * 1.7), 1 / (9 + 6 * hash(n * 4.9))]);
        }
      }
    }
    for (const l of terrain.lakes.list) {
      if (l.level <= 0 || l.lava || !isEmber(l.face, l.ci, l.cj)) continue;
      for (const k of l.points) {
        const i = k % S, j = Math.floor(k / S);
        if (terrain.heights[l.face][k] > l.level - 25) continue;
        for (let q = 0; q < 2; q++, n++) {
          // Leaves gather in loose rafts: most cells few, some many.
          if (hash(Math.floor(i / 2) * 31 + Math.floor(j / 2) * 57 + l.face) < 0.35 && q > 0) continue;
          const x = i + (hash(n * 3.3) - 0.5), y = j + (hash(n * 6.1) - 0.5), a = hash(n * 8.3) * 6.283, d = 0.12;
          this.floats.push([...at(l.face, x, y, l.level), ...at(l.face, x + Math.cos(a) * d, y + Math.sin(a) * d, l.level), ...at(l.face, x + Math.cos(a + 0.6) * d * 2, y + Math.sin(a + 0.6) * d * 2, l.level), 16 + Math.floor(hash(n * 9.7) * 16), 0.16 + 0.14 * hash(n * 2.9), hash(n * 1.3), 1 / (28 + 20 * hash(n * 5.9))]);
        }
      }
    }
  }

  private material(): THREE.MeshStandardNodeMaterial {
    const map = leafSheet();
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.4 });
    const A: N = attribute('lA', 'vec3'), M: N = attribute('lM', 'vec3'), B: N = attribute('lB', 'vec3'), C: N = attribute('lC', 'vec4');
    const floating: N = C.x.greaterThan(15.5);
    const cell: N = select(floating, C.x.sub(16), C.x);
    const seed: N = C.z.mul(97.3);
    const t: N = fract(seaTime.mul(C.w).add(C.z));
    m.positionNode = Fn(() => {
      // 0..1 on the way; a falling leaf lies on the ground for its last tenth.
      const u: N = select(floating, t, smoothstep(0.0, 0.9, t).mul(0.35).add(t.div(0.9).min(1).mul(0.65)));
      const air: N = select(floating, float(0), float(1).sub(smoothstep(0.82, 0.9, t)));
      const a: N = mix(A, M, u), b: N = mix(M, B, u);
      const c: N = mix(a, b, u).toVar();
      const up: N = normalize(c);
      const e1: N = normalize(cross(up, vec3(0.31, 0.83, 0.47)));
      const e2: N = cross(up, e1);
      // Rocking from side to side as it falls, each leaf in its own circle; on the water a slow bob.
      const sw: N = seaTime.mul(1.7).add(seed);
      const off: N = e1.mul(sin(sw).mul(0.45)).add(e2.mul(cos(sw.mul(0.77).add(seed)).mul(0.35))).mul(air);
      const turn: N = select(floating, seed.add(seaTime.mul(0.12).mul(sin(seed))), select(t.greaterThan(0.9), seed, seed.add(t.sub(0.9).mul(14))));
      const tilt: N = sin(sw.mul(1.31)).mul(1.15).mul(air);
      const x: N = e1.mul(cos(turn)).add(e2.mul(sin(turn)));
      const y0: N = e2.mul(cos(turn)).sub(e1.mul(sin(turn)));
      const y: N = y0.mul(cos(tilt)).add(up.mul(sin(tilt)));
      // Grows in and shrinks out at the ends of its way, and with distance.
      const far: N = smoothstep(NEAR_M, NEAR_M * 0.75, length(c.sub(cameraPosition)));
      const s: N = C.y.mul(smoothstep(0.0, 0.06, t)).mul(float(1).sub(smoothstep(0.95, 1.0, t))).mul(far);
      return c.add(off).add(x.mul(positionGeometry.x.mul(s))).add(y.mul(positionGeometry.y.mul(s)));
    })();
    const cv: N = varying(cell);
    const tile: N = floor(cv.add(0.5));
    const uv0: N = varying(positionGeometry.xy.add(0.5));
    // (Row 0 of the sheet is its top; the texture is loaded top-up, so v counts from the bottom.)
    const st: N = vec2(mod(tile, 4).add(uv0.x), float(3).sub(floor(tile.div(4))).add(uv0.y)).div(4);
    const px: N = texture(map, st);
    // As deep as the leaves on the trees and the ground.
    m.colorNode = vec4(px.rgb.mul(vec3(0.72, 0.64, 0.5)), px.a);
    // Lit like the ground it falls to (mostly from above), so a turning leaf never flashes black.
    const upW: N = normalize(positionWorld);
    m.normalNode = normalize(cameraViewMatrix.mul(vec4(upW, 0)).xyz);
    m.outputNode = vec4(cardFog(output.rgb, positionWorld), output.a);
    m.name = 'leaf-fall';
    return m;
  }

  /** Each frame: the leaves near the camera, looked over again when it has moved a few metres or once a second. */
  update(dt: number, camera: THREE.Camera): void {
    const mesh = this.mesh;
    if (!mesh) return;
    this.wait -= dt;
    const c = camera.position;
    if (this.wait > 0 && this.last.distanceToSquared(c) < 25) return;
    this.wait = 1;
    this.last.copy(c);
    const [A, M, B, C] = this.attrs;
    const a = A.array as Float32Array, m = M.array as Float32Array, b = B.array as Float32Array, k = C.array as Float32Array;
    let n = 0;
    const near2 = NEAR_M * NEAR_M;
    for (let q = 0; q < this.trees.length && n < MAX_FALL; q++) {
      const x = this.dirs[q * 3], y = this.dirs[q * 3 + 1], z = this.dirs[q * 3 + 2];
      const dx = x * R - c.x, dy = y * R - c.y, dz = z * R - c.z;
      if (dx * dx + dy * dy + dz * dz > near2) continue;
      const t = this.trees[q];
      if (!this.standing(t)) continue;
      const sp = this.list.species[t];
      const size = this.list.size[t] / 255;
      // (Step 95: the Crimson Elder sheds far more, from far higher.)
      const elder = t === this.list.old;
      const h = elder ? 27 : sp === EMBERWOOD ? 8 + 4 * size : sp === GOLDENOAK ? 11 + 5 * size : 14 + 5 * size;
      const rad = elder ? 13 : sp === EMBERWOOD ? 3.6 : sp === GOLDENOAK ? 5.4 : 3.8;
      // Two directions along the ground.
      const l1 = Math.hypot(z, x) || 1;
      const e1x = z / l1, e1z = -x / l1;
      const e2x = y * e1z, e2y = z * e1x - x * e1z, e2z = -y * e1x;
      const g0 = this.ground(x, y, z);
      for (let i = 0; i < (elder ? ELDER_LEAVES : PER_TREE) && n < MAX_FALL; i++, n++) {
        const s = t * 13.7 + i * 3.9;
        const az = hash(s) * 6.283, rr = rad * Math.sqrt(hash(s + 1.1));
        const px = Math.cos(az) * rr, py = Math.sin(az) * rr;
        // From inside the crown, out a little on the wind, to the ground there.
        const wind = 0.8 + 2.2 * hash(s + 2.2);
        const y0 = g0 + h * (0.35 + 0.45 * hash(s + 3.3));
        const top = R + y0;
        const sx = x + (e1x * px + e2x * py) / R, sy = y + (e2y * py) / R, sz = z + (e1z * px + e2z * py) / R;
        const ex = sx + (e1x * wind) / R, ey = sy, ez = sz + (e1z * wind) / R;
        const sl = Math.hypot(sx, sy, sz), el = Math.hypot(ex, ey, ez);
        const low = R + this.ground(ex / el, ey / el, ez / el) + 0.05;
        const o = n * 3;
        a[o] = (sx / sl) * top; a[o + 1] = (sy / sl) * top; a[o + 2] = (sz / sl) * top;
        b[o] = (ex / el) * low; b[o + 1] = (ey / el) * low; b[o + 2] = (ez / el) * low;
        m[o] = (a[o] + b[o]) / 2; m[o + 1] = (a[o + 1] + b[o + 1]) / 2; m[o + 2] = (a[o + 2] + b[o + 2]) / 2;
        const f = n * 4;
        k[f] = (hash(s + 4.4) < 0.85 ? ROW[sp] : 3) * 4 + Math.floor(hash(s + 5.5) * 4);
        k[f + 1] = 0.17 + 0.1 * hash(s + 6.6);
        k[f + 2] = hash(s + 7.7);
        k[f + 3] = 1 / ((top - low) / (0.9 + 0.5 * hash(s + 8.8)) + 1.5);
      }
    }
    this.counts.fall = n;
    let w = 0;
    for (const l of this.floats) {
      if (w >= MAX_FLOAT) break;
      const dx = l[0] - c.x, dy = l[1] - c.y, dz = l[2] - c.z;
      if (dx * dx + dy * dy + dz * dz > near2) continue;
      for (let i = 0; i < 3; i++) { a[n * 3 + i] = l[i]; m[n * 3 + i] = l[3 + i]; b[n * 3 + i] = l[6 + i]; }
      for (let i = 0; i < 4; i++) k[n * 4 + i] = l[9 + i];
      n++;
      w++;
    }
    this.counts.float = w;
    (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n;
    mesh.visible = n > 0;
    for (const at of this.attrs) at.needsUpdate = true;
  }
}
