import * as THREE from 'three/webgpu';
import { KeptTextureLoader } from './keptTexture';
import { abs, attribute, float, fract, length, normalize, normalWorldGeometry, positionWorld, pow, smoothstep, texture, uv, vec2, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { R, valueNoise } from './terrainMath';
import { seaTime } from './sea';
import { cubePos, spherifyInt } from '../sim/cube';
import { GRID_N } from '../sim/planetConstants';
import type { River } from '../sim/rivers';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;

const S = GRID_N + 1;
/** Ripple rings per spring. */
const RINGS = 5;

/**
 * Natural landmarks, water set: springs (look only, as the plan's table says). Where each river rises, a ring of wet,
 * mossy stones round its first pool, and rings spreading on the water where the spring wells up from below. Render
 * only: the rules already put the river's start there (src/sim/rivers.ts).
 */
export class SpringView {
  readonly group = new THREE.Group();

  constructor(rivers: readonly River[], ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'springs';
    if (!rivers.length) return;
    const rocks: THREE.BufferGeometry[] = [];
    const ringPos: number[] = [], ringUv: number[] = [], ringPh: number[] = [], ringIdx: number[] = [];
    const up = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), q = new THREE.Vector3();
    rivers.forEach((r, ri) => {
      const k = r.path[0];
      const s = spherifyInt(cubePos(r.face, k % S, (k / S) | 0));
      up.set(s[0], s[1], s[2]).normalize();
      t1.set(0, 0, 1).cross(up);
      if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0).cross(up);
      t1.normalize();
      t2.crossVectors(up, t1);
      const level = r.surface[0] / 100;
      // Stones: a broken ring round the pool, bigger on the uphill side (away from where the river leaves).
      const k1 = r.path[Math.min(2, r.path.length - 1)];
      const s1 = spherifyInt(cubePos(r.face, k1 % S, (k1 / S) | 0));
      const out = new THREE.Vector3(s1[0], s1[1], s1[2]).normalize().sub(up);
      out.addScaledVector(up, -out.dot(up)).normalize();
      const STONES = 11;
      for (let n = 0; n < STONES; n++) {
        const h1 = hash(ri * 31 + n * 7.7), h2 = hash(ri * 17 + n * 3.1), h3 = hash(ri * 5 + n * 11.3);
        const ang = (n / STONES) * Math.PI * 2 + (h1 - 0.5) * 0.4;
        const dirX = Math.cos(ang), dirY = Math.sin(ang);
        const dx = t1.x * dirX + t2.x * dirY, dy = t1.y * dirX + t2.y * dirY, dz = t1.z * dirX + t2.z * dirY;
        // Downstream: the gap where the water runs out.
        const downstream = dx * out.x + dy * out.y + dz * out.z;
        if (downstream > 0.75) continue;
        const ring = 3.6 + 1.2 * h2;
        q.copy(up).multiplyScalar(R).add(new THREE.Vector3(dx, dy, dz).multiplyScalar(ring)).normalize();
        const g = ground(q.x, q.y, q.z);
        const size = (0.45 + 0.6 * h3) * (downstream < -0.3 ? 1.35 : 1);
        rocks.push(stone(q, Math.max(g, level - 0.2), size, ri * 100 + n));
      }
      // Ripple rings: flat quads on the pool's surface; each ring grows and fades in its own time.
      for (let n = 0; n < RINGS; n++) {
        const h1 = hash(ri * 13 + n * 5.3), h2 = hash(ri * 7 + n * 9.1);
        const c = up.clone().multiplyScalar(R).addScaledVector(t1, (h1 - 0.5) * 2.2).addScaledVector(t2, (h2 - 0.5) * 2.2).normalize();
        const base = ringPos.length / 3;
        const size = 2.4;
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const v = c.clone().multiplyScalar(R + level + 0.03).addScaledVector(t1, a * size).addScaledVector(t2, b * size);
          ringPos.push(v.x, v.y, v.z);
          ringUv.push((a + 1) / 2, (b + 1) / 2);
          ringPh.push(n / RINGS + h1 * 0.3);
        }
        ringIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    });
    if (rocks.length) {
      const geo = mergeGeometries(rocks);
      for (const g of rocks) g.dispose();
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, rockMaterial());
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = 'spring-stones';
      this.group.add(mesh);
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(ringPos, 3));
    rg.setAttribute('uv', new THREE.Float32BufferAttribute(ringUv, 2));
    rg.setAttribute('ringPhase', new THREE.Float32BufferAttribute(ringPh, 1));
    rg.setIndex(ringIdx);
    rg.computeBoundingSphere();
    const rm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const life: N = fract(seaTime.mul(0.35).add(attribute('ringPhase', 'float')));
    const d: N = length(uv().sub(vec2(0.5))).mul(2);
    const radius: N = life.mul(0.95);
    const band: N = smoothstep(0.045, 0.0, abs(d.sub(radius)));
    rm.colorNode = vec3(0.75, 0.82, 0.82);
    rm.opacityNode = band.mul(float(1).sub(life)).mul(0.22);
    rm.name = 'spring-rings';
    const rings = new THREE.Mesh(rg, rm);
    rings.name = 'spring-rings';
    rings.renderOrder = 6;
    this.group.add(rings);
  }
}

/** A lumpy, flattened stone of about `size` metres, sunk a little into the ground at direction q. */
function stone(q: THREE.Vector3, groundM: number, size: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 2);
  g.deleteAttribute('uv');
  const p = g.attributes.position as THREE.BufferAttribute;
  const up = q.clone().normalize();
  const t1 = new THREE.Vector3(0, 0, 1).cross(up);
  if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0).cross(up);
  t1.normalize();
  const t2 = new THREE.Vector3().crossVectors(up, t1);
  const centre = up.clone().multiplyScalar(R + groundM + size * 0.15);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = valueNoise(v.x * 1.7 + seed * 0.37, v.y * 1.7, v.z * 1.7);
    const k = size * (0.85 + 0.35 * n);
    // (z to -t2 keeps the mesh right-handed: (t1, up, -t2) like (x, y, z), so the faces still point outwards.)
    const out = centre.clone().addScaledVector(t1, v.x * k * 1.1).addScaledVector(t2, -v.z * k * 0.9).addScaledVector(up, v.y * k * 0.55);
    p.setXYZ(i, out.x, out.y, out.z);
  }
  g.computeVertexNormals();
  return g;
}

function rockMaterial(): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.6, metalness: 0 });
  const map = new KeptTextureLoader().load(`${import.meta.env.BASE_URL}textures/landmarks/wetrock.jpg`);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const p: N = positionWorld.div(1.6);
  const n: N = normalize(normalWorldGeometry);
  const w0: N = pow(abs(n), vec3(4));
  const w: N = w0.div(w0.x.add(w0.y).add(w0.z));
  mat.colorNode = texture(map, p.zy).rgb.mul(w.x).add(texture(map, p.xz).rgb.mul(w.y)).add(texture(map, p.xy).rgb.mul(w.z)).mul(1.9);
  return mat;
}

function hash(x: number): number {
  const s = Math.sin(x * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}
