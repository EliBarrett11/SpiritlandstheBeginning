import * as THREE from 'three/webgpu';
import { KeptTextureLoader } from './keptTexture';
import { abs, mix, normalize, normalWorldGeometry, positionWorld, pow, smoothstep, texture, vec3, dot } from 'three/tsl';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { R, valueNoise } from './terrainMath';
import type { BoneList } from '../sim/bones';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/**
 * Step 64f: giant beast bones drawn (render only; the rules choose the spots, src/sim/bones.ts). Each is the skeleton
 * of a huge old beast lying where it died, half sunk into the meadow: a curved spine of worn vertebrae, a cage of ribs
 * arching up to about a fifth of its length (some broken short, some leaning), a pelvis, a long skull with its jaw
 * fallen beside it, two curved tusks, and a few leg bones lying loose. Code-built tubes and lumps, textured with the
 * T9 bleached bone (triplanar), darker and greener where it meets the grass. All skeletons are one mesh, one draw call.
 */

const hashU = (a: number, b: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** A tube along points (local metres), radius tapering from r0 to r1. */
export function tube(pts: THREE.Vector3[], r0: number, r1: number, seg = 18, radial = 7): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts);
  const g = new THREE.TubeGeometry(curve, seg, 1, radial, false);
  const p = g.attributes.position as THREE.BufferAttribute;
  // Scale each ring about its centre: TubeGeometry lays rings in order, (radial + 1) vertices each.
  for (let s = 0; s <= seg; s++) {
    const t = s / seg;
    const c = curve.getPointAt(t);
    const r = r0 + (r1 - r0) * t;
    // Knobbly ends, like a real long bone.
    const knob = 1 + 0.35 * Math.max(0, 1 - t * 8) + 0.25 * Math.max(0, 1 - (1 - t) * 8);
    for (let k = 0; k <= radial; k++) {
      const i = s * (radial + 1) + k;
      p.setXYZ(i, c.x + (p.getX(i) - c.x) * r * knob, c.y + (p.getY(i) - c.y) * r * knob, c.z + (p.getZ(i) - c.z) * r * knob);
    }
  }
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  return g;
}

/** A worn lump (vertebra, pelvis, skull parts): a noisy ellipsoid. */
export function lump(c: THREE.Vector3, rx: number, ry: number, rz: number, seed: number, rough = 0.18, rotY = 0, rotZ = 0): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  const e = new THREE.Euler(0, rotY, rotZ);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i), p.getY(i), p.getZ(i));
    const n = 1 + rough * valueNoise(v.x * 2.3 + seed, v.y * 2.3, v.z * 2.3 - seed);
    v.set(v.x * rx * n, v.y * ry * n, v.z * rz * n).applyEuler(e).add(c);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  return g;
}

/** One skeleton, 14 m long, in local metres: +x nose, +y up, ground at y = 0. */
export function skeleton(seed: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  // The spine: a gentle S from the tail (sunk) up over the ribs to the neck.
  const spineAt = (x: number): THREE.Vector3 => V(x, 0.25 + 0.55 * Math.exp(-(((x - 0.5) / 3.2) ** 2)) - 0.25 * Math.max(0, (-x - 3) / 4), 0.25 * Math.sin(x * 0.35 + seed));
  for (let k = 0; k < 26; k++) {
    const x = -7 + k * 0.5;
    const c = spineAt(x);
    const big = Math.max(0.35, 1 - Math.max(0, -x - 1) / 7);
    parts.push(lump(c, 0.2 * big, 0.26 * big, 0.24 * big, seed + k, 0.22, 0, 0));
    // A spine fin (the bony ridge above each vertebra) over the back.
    if (x > -3 && x < 4) parts.push(lump(V(c.x, c.y + 0.32 * big, c.z), 0.06, 0.22 * big, 0.05, seed + k * 3, 0.15, 0, 0.3));
  }
  // The rib cage: 9 pairs, tallest in the middle; some broken short, some leaning.
  for (let k = 0; k < 9; k++) {
    const x = -2.6 + k * 0.7;
    const env = 0.55 + 0.45 * Math.sin(((k + 0.5) / 9) * Math.PI);
    for (const side of [-1, 1]) {
      const h = hashU(seed + k, side);
      const c = spineAt(x);
      const lean = (h - 0.5) * 0.6;
      const H = 2.9 * env, W = 2.1 * env;
      let pts = [
        V(c.x, c.y + 0.05, c.z + side * 0.15),
        V(c.x + 0.1, c.y + H * 0.55, c.z + side * W * 0.62),
        V(c.x + 0.25 + lean, H * 0.85, c.z + side * W * 1.02),
        V(c.x + 0.4 + lean, H * 0.4, c.z + side * W * 1.18),
        V(c.x + 0.45 + lean, -0.25, c.z + side * W * 1.1),
      ];
      // About one rib in four is snapped off.
      if (h < 0.25) pts = pts.slice(0, 3);
      parts.push(tube(pts, 0.12 * (0.7 + env * 0.4), 0.07, 16, 6));
    }
  }
  // The pelvis: two broad flat lumps over the hips.
  const hip = spineAt(-3.6);
  for (const side of [-1, 1]) parts.push(lump(V(hip.x, hip.y + 0.1, hip.z + side * 0.55), 0.75, 0.32, 0.45, seed + 40 + side, 0.25, side * 0.4, 0));
  // The skull: a long, low head lying a little on its side, a heavy brow, a snout; the jaw beside it; two tusks.
  const neck = spineAt(5.6);
  const sk = V(neck.x + 0.9, 0.55, neck.z + 0.2);
  parts.push(lump(sk, 0.95, 0.62, 0.7, seed + 50, 0.16, 0.15, -0.12));
  parts.push(lump(V(sk.x + 1.05, sk.y - 0.12, sk.z + 0.12), 0.85, 0.38, 0.45, seed + 51, 0.14, 0.15, -0.2));
  for (const side of [-1, 1]) parts.push(lump(V(sk.x - 0.1, sk.y + 0.3, sk.z + side * 0.55), 0.35, 0.22, 0.25, seed + 52 + side, 0.2, 0, 0));
  parts.push(tube([V(sk.x - 0.4, 0.05, sk.z + 1.0), V(sk.x + 0.6, 0.08, sk.z + 1.25), V(sk.x + 1.7, 0.02, sk.z + 1.05)], 0.16, 0.1, 10, 6));
  for (const side of [-1, 1]) {
    parts.push(tube([
      V(sk.x + 1.2, sk.y - 0.15, sk.z + side * 0.4),
      V(sk.x + 2.1, sk.y - 0.05, sk.z + side * 0.8),
      V(sk.x + 2.6, sk.y + 0.6, sk.z + side * 1.0),
      V(sk.x + 2.4, sk.y + 1.15, sk.z + side * 0.85),
    ], 0.17, 0.03, 14, 7));
  }
  // A few leg bones lying loose.
  for (let k = 0; k < 4; k++) {
    const h = hashU(seed + 60 + k, 1), h2 = hashU(seed + 70 + k, 2);
    const x = -4 + k * 2.3 + h, z = (k % 2 ? 1 : -1) * (2.6 + h2 * 1.2);
    const a = h2 * Math.PI;
    const L = 1.6 + h * 1.0;
    parts.push(tube([V(x - Math.cos(a) * L / 2, 0.08, z - Math.sin(a) * L / 2), V(x, 0.14, z), V(x + Math.cos(a) * L / 2, 0.06, z + Math.sin(a) * L / 2)], 0.15, 0.13, 10, 7));
  }
  const flat = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  for (const p of parts) p.dispose();
  // Shared corners again, so the normals come out smooth.
  return mergeVertices(flat, 1e-4);
}

export class BeastBonesView {
  readonly group = new THREE.Group();

  constructor(list: BoneList, ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'beast-bones';
    if (!list.count) return;
    const parts: THREE.BufferGeometry[] = [];
    const up = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), q = new THREE.Vector3();
    for (let k = 0; k < list.count; k++) {
      const g = skeleton(k * 13.7 + (list.look[k] % 997));
      up.set(list.pos[k * 3], list.pos[k * 3 + 1], list.pos[k * 3 + 2]).normalize();
      const ref = Math.abs(up.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
      const a = (list.yaw[k] / 256) * Math.PI * 2;
      const t1 = new THREE.Vector3().crossVectors(ref, up).normalize();
      const t2 = new THREE.Vector3().crossVectors(up, t1);
      e1.copy(t1).multiplyScalar(Math.cos(a)).addScaledVector(t2, Math.sin(a));
      e2.crossVectors(up, e1);
      const s = list.lengthCm[k] / 1400;
      const p = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const lx = p.getX(i) * s, ly = p.getY(i) * s, lz = p.getZ(i) * s;
        // Each point follows the ground under it, so the skeleton lies on the slope.
        q.copy(up).multiplyScalar(R).addScaledVector(e1, lx).addScaledVector(e2, lz).normalize();
        const r = R + ground(q.x, q.y, q.z) + ly;
        p.setXYZ(i, q.x * r, q.y * r, q.z * r);
      }
      g.computeVertexNormals();
      parts.push(g);
    }
    const geom = mergeGeometries(parts);
    for (const p of parts) p.dispose();
    geom.computeBoundingSphere();
    const mesh = new THREE.Mesh(geom, boneMaterial());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = 'beast-bones';
    this.group.add(mesh);
  }
}

export function boneMaterial(): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.78, metalness: 0 });
  const map = new KeptTextureLoader().load(`${import.meta.env.BASE_URL}textures/landmarks/bone.jpg`);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const p: N = positionWorld.div(0.9);
  const n: N = normalize(normalWorldGeometry);
  const w0: N = pow(abs(n), vec3(4));
  const w: N = w0.div(w0.x.add(w0.y).add(w0.z));
  const c: N = texture(map, p.zy).rgb.mul(w.x).add(texture(map, p.xz).rgb.mul(w.y)).add(texture(map, p.xy).rgb.mul(w.z));
  // Darker and greener low down, where it is sunk in the grass; lichen and dirt in the hollows that face down.
  const upDir: N = normalize(positionWorld);
  const facing: N = dot(n, upDir);
  const dirt: N = smoothstep(0.2, -0.6, facing);
  const tone: N = mix(c.mul(vec3(1.02, 0.98, 0.9)), c.mul(vec3(0.42, 0.45, 0.3)), dirt.mul(0.8));
  mat.colorNode = tone;
  return mat;
}
