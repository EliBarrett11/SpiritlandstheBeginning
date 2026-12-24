import * as THREE from 'three/webgpu';
import { KeptTextureLoader } from './keptTexture';
import { abs, attribute, float, floor, mix, mod, mx_noise_float, mx_worley_noise_float, normalize, positionGeometry, positionWorld, sin, smoothstep, texture, transformNormalToView, uv, varying, vec2, vec3 } from 'three/tsl';
import { R, valueNoise } from './terrainMath';
import { cubePos, spherifyInt } from '../sim/cube';
import type { EmberMark, EmberShapes } from '../sim/ember';
import { GRID_N } from '../sim/planetConstants';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;

const CELL_M = ((Math.PI / 2) * R) / GRID_N;
/** A hollow's drift: how deep the leaves lie in the middle (m), its rings and spokes, and the loose leaves on top. */
const DRIFT_M = 0.8;
const RINGS = 14;
const SPOKES = 40;
const LOOSE = 420;
/** Toadstools in a ring, and the small ones between and around them. */
const BIG = 13;
const SMALL = 16;

/**
 * Step 95: Emberleaf's landmarks drawn (render only; the rules place them, src/sim/ember.ts). The Crimson Elder itself is
 * drawn with the trees (src/render/treeShapes.ts buildElder).
 *  - Leaf-filled hollows: a soft, lumpy drift of fallen leaves filling each dip to about a person's waist, thinning out
 *    towards the rim, with single leaves lying every way on top.
 *  - Mushroom rings: big scarlet toadstools with pale warts, gills and a skirt on the stem, standing in a circle, small
 *    brown ones among them.
 */
export class EmberLandmarksView {
  readonly group = new THREE.Group();

  constructor(ember: EmberShapes | null, private readonly ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'ember-landmarks';
    if (!ember) return;
    const rnd = mulberry(0xe95b);
    if (ember.hollows.length) this.drifts(ember.hollows, rnd);
    if (ember.rings.length) this.toadstools(ember.rings, rnd);
  }

  private frame(m: EmberMark): { up: THREE.Vector3; e1: THREE.Vector3; e2: THREE.Vector3 } {
    const s = spherifyInt(cubePos(m.face, m.ci, m.cj));
    const up = new THREE.Vector3(s[0], s[1], s[2]).normalize();
    const e1 = new THREE.Vector3(0, 0, 1).cross(up);
    if (e1.lengthSq() < 1e-6) e1.set(1, 0, 0).cross(up);
    e1.normalize();
    return { up, e1, e2: new THREE.Vector3().crossVectors(up, e1) };
  }

  /** The point x, y metres from a mark's middle along the ground, lift metres above it. */
  private at(f: { up: THREE.Vector3; e1: THREE.Vector3; e2: THREE.Vector3 }, x: number, y: number, lift: number): THREE.Vector3 {
    const d = f.up.clone().multiplyScalar(R).addScaledVector(f.e1, x).addScaledVector(f.e2, y).normalize();
    return d.multiplyScalar(R + this.ground(d.x, d.y, d.z) + lift);
  }

  private drifts(hollows: readonly EmberMark[], rnd: () => number): void {
    const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
    const loose: THREE.Matrix4[] = [];
    const cells: number[] = [];
    const v = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
    for (const h of hollows) {
      const f = this.frame(h);
      const reach = h.rCells * CELL_M * 0.98;
      const salt = rnd() * 50;
      const lift = (x: number, y: number): number => {
        const d = Math.hypot(x, y) / reach;
        // Deep and lumpy in the middle; at the rim it dips under the ground, on a ragged line.
        const lump = 0.16 * valueNoise(x * 0.55 + salt, y * 0.55, salt) + 0.07 * valueNoise(x * 1.7, y * 1.7 + salt, 3.1);
        const t = Math.max(0, 1 - d);
        return DRIFT_M * Math.min(1, t * 1.9) ** 0.8 + lump * Math.min(1, t * 4 + 0.35) - 0.1 * smooth(0.72, 1, d) - 0.12 * smooth(0.93, 1, d);
      };
      const base = pos.length / 3;
      for (let a = 0; a <= RINGS; a++)
        for (let s = 0; s < SPOKES; s++) {
          const d = reach * (a / RINGS) ** 0.9, ang = ((s + (a & 1) * 0.5) / SPOKES) * Math.PI * 2;
          const x = Math.cos(ang) * d, y = Math.sin(ang) * d;
          v.copy(this.at(f, x, y, lift(x, y)));
          pos.push(v.x, v.y, v.z);
          uvs.push(x / 1.7, y / 1.7);
        }
      for (let a = 0; a < RINGS; a++)
        for (let s = 0; s < SPOKES; s++) {
          const s1 = (s + 1) % SPOKES, o = a & 1;
          const p0 = base + a * SPOKES + s, p1 = base + a * SPOKES + s1, q0 = base + (a + 1) * SPOKES + s, q1 = base + (a + 1) * SPOKES + s1;
          // (Every second ring is turned half a step: the triangles lean one way, then the other.)
          if (o) idx.push(p0, q0, q1, p0, q1, p1);
          else idx.push(p0, q0, p1, p1, q0, q1);
        }
      for (let n = 0; n < LOOSE; n++) {
        const d = reach * 0.97 * Math.sqrt(rnd()), ang = rnd() * Math.PI * 2;
        const x = Math.cos(ang) * d, y = Math.sin(ang) * d;
        const p = this.at(f, x, y, Math.max(0, lift(x, y)) + 0.05);
        // Lying loosely: each its own way up, some standing half on edge.
        Z.copy(p).normalize().addScaledVector(f.e1, (rnd() - 0.5) * 1.5).addScaledVector(f.e2, (rnd() - 0.5) * 1.5).normalize();
        const turn = rnd() * Math.PI * 2;
        X.copy(f.e1).multiplyScalar(Math.cos(turn)).addScaledVector(f.e2, Math.sin(turn));
        Y.crossVectors(Z, X).normalize();
        X.crossVectors(Y, Z);
        const s = 0.2 + rnd() * 0.14;
        loose.push(new THREE.Matrix4().makeBasis(X.clone().multiplyScalar(s), Y.clone().multiplyScalar(s), Z.clone().multiplyScalar(s)).setPosition(p));
        cells.push(rnd() < 0.55 ? Math.floor(rnd() * 4) : 4 + Math.floor(rnd() * 12));
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
    const map = load('landmarks/leafbed.jpg');
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    // Two layers of the photographed leaf litter, turned against each other, so the pattern never repeats in the bowl.
    const u0: N = uv();
    const a: N = texture(map, u0).rgb, b: N = texture(map, vec2(u0.y.mul(0.83).add(0.31), u0.x.mul(-0.83).add(0.12))).rgb;
    const patch: N = smoothstep(-0.15, 0.2, mx_noise_float(u0.mul(1.1)));
    m.colorNode = mix(a, b.mul(vec3(1.25, 1.5, 1.1)), patch);
    m.name = 'leaf-drift';
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    mesh.name = 'leaf-drifts';
    this.group.add(mesh);

    const quad = new THREE.PlaneGeometry(1, 1);
    quad.setAttribute('iCell', new THREE.InstancedBufferAttribute(Float32Array.from(cells), 1));
    const lm = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.4 });
    const tile: N = floor(varying(attribute('iCell', 'float')).add(0.5));
    // (Row 0 of the sheet is its top; the texture is loaded top-up, so v counts from the bottom.)
    const px: N = texture(load('loose-leaves.png'), vec2(mod(tile, 4).add(uv().x), float(3).sub(floor(tile.div(4))).add(uv().y)).div(4));
    lm.colorNode = px.rgb.mul(vec3(0.6, 0.52, 0.42));
    lm.opacityNode = px.a;
    // Lit from above like the drift they lie on, whichever way each is turned.
    lm.normalNode = transformNormalToView(normalize(positionWorld));
    lm.name = 'drift-leaves';
    const lv = new THREE.InstancedMesh(quad, lm, loose.length);
    loose.forEach((x, n) => lv.setMatrixAt(n, x));
    lv.receiveShadow = true;
    lv.computeBoundingSphere();
    lv.name = 'drift-leaves';
    this.group.add(lv);
  }

  private toadstools(rings: readonly EmberMark[], rnd: () => number): void {
    const big: THREE.Matrix4[] = [], small: THREE.Matrix4[] = [];
    const add = (f: ReturnType<EmberLandmarksView['frame']>, x: number, y: number, s: number, lean: number, out: THREE.Matrix4[]): void => {
      const p = this.at(f, x, y, -0.03 * s);
      const Y = p.clone().normalize();
      Y.addScaledVector(f.e1, (rnd() - 0.5) * lean).addScaledVector(f.e2, (rnd() - 0.5) * lean).normalize();
      const X = f.e1.clone().multiplyScalar(Math.cos(rnd() * 6.283)).addScaledVector(f.e2, Math.sin(rnd() * 6.283));
      const Z = new THREE.Vector3().crossVectors(X, Y).normalize();
      X.crossVectors(Y, Z);
      const w = s * (0.88 + rnd() * 0.24);
      out.push(new THREE.Matrix4().makeBasis(X.multiplyScalar(w), Y.multiplyScalar(s), Z.multiplyScalar(w)).setPosition(p));
    };
    for (const m of rings) {
      const f = this.frame(m);
      const rad = 2.7 + rnd() * 0.9, turn = rnd() * 6.283;
      for (let k = 0; k < BIG; k++) {
        // A true circle, a little uneven; big and half-grown ones in turn.
        const a = turn + ((k + (rnd() - 0.5) * 0.35) / BIG) * Math.PI * 2, d = rad * (0.95 + rnd() * 0.1);
        add(f, Math.cos(a) * d, Math.sin(a) * d, k % 3 === 1 ? 0.4 + rnd() * 0.15 : 0.65 + rnd() * 0.4, 0.22, big);
      }
      for (let k = 0; k < SMALL; k++) {
        const a = rnd() * Math.PI * 2, d = rad * (0.86 + rnd() * 0.32);
        add(f, Math.cos(a) * d, Math.sin(a) * d, 0.16 + rnd() * 0.16, 0.5, small);
      }
    }
    const geo = toadstoolGeometry();
    for (const [list, red, name] of [[big, true, 'toadstools'], [small, false, 'small-mushrooms']] as const) {
      const mesh = new THREE.InstancedMesh(geo, toadstoolMaterial(red), list.length);
      list.forEach((x, n) => mesh.setMatrixAt(n, x));
      mesh.castShadow = red;
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      mesh.name = name;
      this.group.add(mesh);
    }
  }
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function load(name: string): THREE.Texture {
  const t = new KeptTextureLoader().load(`${import.meta.env.BASE_URL}textures/${name}`);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A toadstool one metre tall, turned round its stem; part: 0 stem, 1 cap, 2 gills, 3 skirt. */
function toadstoolGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], part: number[] = [], idx: number[] = [];
  const S = 24;
  const lathe = (prof: [number, number][], kind: number, wave = 0): void => {
    const base = pos.length / 3;
    for (const [r, y] of prof)
      for (let s = 0; s <= S; s++) {
        const a = (s / S) * Math.PI * 2;
        const w = 1 + wave * (0.6 * Math.sin(a * 3 + 0.7) + 0.4 * Math.sin(a * 5));
        pos.push(Math.cos(a) * r * w, y - (wave ? r * r * 0.12 * Math.sin(a * 2 + 1) : 0), Math.sin(a) * r * w);
        part.push(kind);
      }
    for (let k = 0; k < prof.length - 1; k++)
      for (let s = 0; s < S; s++) {
        const a = base + k * (S + 1) + s, b = a + S + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
  };
  // Stem: a swollen foot, slim, widening into the cap.
  lathe([[0.02, -0.06], [0.13, -0.04], [0.15, 0.05], [0.115, 0.15], [0.085, 0.32], [0.075, 0.55], [0.085, 0.76]], 0);
  // The skirt: a thin ragged collar hanging under the cap.
  lathe([[0.08, 0.63], [0.12, 0.6], [0.165, 0.53]], 3, 0.12);
  // Gills: from the stem out to the rim, hollowed upwards.
  lathe([[0.08, 0.75], [0.2, 0.765], [0.32, 0.735], [0.425, 0.68]], 2, 0.03);
  // Cap: rolled rim, over the dome to the top.
  lathe([[0.425, 0.68], [0.45, 0.69], [0.455, 0.72], [0.43, 0.79], [0.37, 0.87], [0.28, 0.935], [0.17, 0.98], [0.07, 0.998], [0.0, 1.0]], 1, 0.03);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('part', new THREE.Float32BufferAttribute(part, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function toadstoolMaterial(red: boolean): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, side: THREE.DoubleSide });
  const p: N = varying(positionGeometry);
  const part: N = varying(attribute('part', 'float'));
  const rad: N = p.xz.length();
  // Warts: pale flecks over the cap, crowded at the top, a few towards the rim.
  const cell: N = mx_worley_noise_float(vec3(p.x, p.y.mul(0.6), p.z).mul(9.5));
  const wart: N = smoothstep(0.34, 0.26, cell.add(rad.mul(0.12)));
  const streak: N = mx_noise_float(vec3(p.x.mul(14), p.y.mul(3), p.z.mul(14))).mul(0.5).add(0.5);
  const rim: N = smoothstep(0.3, 0.45, rad);
  const cap: N = red
    ? mix(mix(vec3(0.26, 0.011, 0.007), vec3(0.34, 0.04, 0.012), rim).mul(streak.mul(0.35).add(0.8)), vec3(0.62, 0.53, 0.38), wart)
    : mix(vec3(0.13, 0.055, 0.022), vec3(0.3, 0.17, 0.08), rim).mul(streak.mul(0.4).add(0.8));
  // Gills: fine plates running out from the stem, dark between them.
  const plate: N = abs(sin(p.z.atan(p.x).mul(42)));
  const gills: N = vec3(0.52, 0.43, 0.3).mul(plate.mul(0.6).add(0.25));
  // Stem: pale and fibrous, earth-stained at the foot, shaded under the cap.
  const stem: N = mix(vec3(0.2, 0.13, 0.075), vec3(0.58, 0.5, 0.37), smoothstep(0.0, 0.22, p.y)).mul(streak.mul(0.35).add(0.7)).mul(float(1).sub(smoothstep(0.55, 0.78, p.y).mul(0.45)));
  const isCap: N = smoothstep(0.9, 0.95, part).mul(float(1).sub(smoothstep(1.05, 1.1, part)));
  const isGill: N = smoothstep(1.9, 1.95, part).mul(float(1).sub(smoothstep(2.05, 2.1, part)));
  m.colorNode = mix(mix(stem, gills, isGill), cap, isCap);
  // A damp sheen on the scarlet skin, none on the warts.
  m.roughnessNode = mix(float(0.85), mix(float(red ? 0.38 : 0.55), float(0.85), wart), isCap);
  m.name = red ? 'toadstool' : 'small-mushroom';
  return m;
}

function mulberry(a: number): () => number {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
