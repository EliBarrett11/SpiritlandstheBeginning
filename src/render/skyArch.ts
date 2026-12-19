import * as THREE from 'three/webgpu';
import { abs, dot, float, int, mix, normalize, normalWorldGeometry, positionWorld, pow, sin, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { R, valueNoise } from './terrainMath';
import type { TerrainTextures } from './terrainTextures';
import { KIND_ARCH, type BoulderList } from '../sim/boulders';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/**
 * Step 64h: the Sky Arch drawn (render only; the rules place its two feet, src/sim/boulders.ts KIND_ARCH, which
 * block walking and building). A natural arch of layered rock 25-35 m tall: thick, weathered feet rooted 2 m into the
 * ground, thinning to a narrower span across the top; its cross-section is lumpy and banded with strata, with
 * overhangs, moss on the up-facing parts and streaks down the sides. Code-built, one mesh, triplanar cliff rock.
 */

const ALONG = 72;
const AROUND = 20;

function hashU(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** One arch between ground points A and B (world, on the ground), tall `H` m, with its own seed. */
function archGeometry(A: THREE.Vector3, B: THREE.Vector3, gA: number, gB: number, H: number, seed: number, ground: (x: number, y: number, z: number) => number): THREE.BufferGeometry {
  const dA = A.clone().normalize(), dB = B.clone().normalize();
  const mid = dA.clone().add(dB).normalize();
  const along = B.clone().sub(A);
  along.addScaledVector(mid, -along.dot(mid));
  const half = along.length() / 2;
  const e1 = along.normalize();
  const e2 = new THREE.Vector3().crossVectors(mid, e1); // across the span
  const pos = new Float32Array((ALONG + 1) * (AROUND + 1) * 3);
  const centre = new THREE.Vector3(), up = new THREE.Vector3(), tan = new THREE.Vector3(), nrm = new THREE.Vector3(), q = new THREE.Vector3();
  const sink = 2.5;
  for (let a = 0; a <= ALONG; a++) {
    const t = a / ALONG;
    // An ellipse from foot to foot (feet vertical, top flat-ish), pushed 2.5 m below ground at both ends.
    const th = Math.PI * (1 - t);
    const x = Math.cos(th) * half * 1.04;
    const yRaw = Math.sin(th);
    const y = yRaw * (H + sink) - sink;
    // The ground under this part, and the up there.
    q.copy(mid).multiplyScalar(R).addScaledVector(e1, x).normalize();
    up.copy(q);
    const g = THREE.MathUtils.lerp(gA, gB, t) * 0.5 + ground(q.x, q.y, q.z) * 0.5;
    centre.copy(q).multiplyScalar(R + g + y);
    // Tangent of the centre line (the derivative of the ellipse), and its normal in the arch's plane.
    tan.copy(e1).multiplyScalar(Math.sin(th) * half).addScaledVector(up, -Math.cos(th) * (H + sink)).normalize();
    nrm.crossVectors(e2, tan).normalize();
    // A slab of rock, wider across than it is thick: 7 m by 5 m over the top, about 11 m by 8 m at the feet, which
    // also flare out where they meet the ground (up to 1.8 times over the lowest 6 m).
    const foot = Math.pow(1 - yRaw, 1.6);
    const lowY = Math.min(1, Math.max(0, (y + sink) / (6 + sink)));
    const flare = 1 + 0.8 * (1 - lowY) * (1 - lowY);
    const wAcross = (3.5 + 2.0 * foot) * flare;
    const wDeep = (2.5 + 1.6 * foot) * flare;
    const hh = R + g + y;
    for (let r = 0; r <= AROUND; r++) {
      const ang = (r / AROUND) * Math.PI * 2;
      // A squarish section (flat sides and top, rounded corners), not a round tube.
      const c0 = Math.cos(ang), s0 = Math.sin(ang);
      const ca = Math.sign(c0) * Math.pow(Math.abs(c0), 0.45), sa = Math.sign(s0) * Math.pow(Math.abs(s0), 0.45);
      // Blocky layered rock: broad lumps, ledges (each stratum juts out at its base and slopes back in, so the
      // layers read as overhangs), and flat fractured faces from a coarse noise on the angle.
      const px = centre.x * 0.18, py = centre.y * 0.18, pz = centre.z * 0.18;
      const lump = 1 + 0.2 * valueNoise(px + seed, py, pz) + 0.06 * valueNoise(px * 4, py * 4 + seed, pz * 4);
      const layer = hh / 1.8 + 0.35 * valueNoise(px * 0.5 + seed, py * 0.5, pz * 0.5);
      const f = layer - Math.floor(layer);
      const ledge = 1 + 0.11 * Math.pow(1 - f, 3) - 0.03;
      const facet = 1 + 0.1 * valueNoise(Math.round(ang * 1.6) + seed, Math.round(hh / 3), 3.1);
      const s = lump * ledge * facet;
      const v = new THREE.Vector3().copy(centre).addScaledVector(e2, ca * wAcross * s).addScaledVector(nrm, sa * wDeep * s);
      const o = (a * (AROUND + 1) + r) * 3;
      pos[o] = v.x; pos[o + 1] = v.y; pos[o + 2] = v.z;
    }
  }
  const idx: number[] = [];
  for (let a = 0; a < ALONG; a++)
    for (let r = 0; r < AROUND; r++) {
      const i0 = a * (AROUND + 1) + r, i1 = i0 + 1, i2 = i0 + AROUND + 1, i3 = i2 + 1;
      idx.push(i0, i2, i1, i1, i2, i3);
    }
  const body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  body.setIndex(idx);
  // Scree: fallen blocks heaped around both feet, half sunk.
  const parts: THREE.BufferGeometry[] = [body.toNonIndexed()];
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 14; i++) {
      const u = hashU(seed + sign, i), w = hashU(i * 3.7, seed - sign);
      const ang = u * Math.PI * 2, dist = 5 + 6 * w;
      const size = 0.5 + 1.4 * hashU(i, seed * 1.3 + sign) * (1 - w * 0.6);
      q.copy(mid).multiplyScalar(R).addScaledVector(e1, sign * half + Math.cos(ang) * dist).addScaledVector(e2, Math.sin(ang) * dist).normalize();
      const gg = ground(q.x, q.y, q.z);
      const rock = new THREE.IcosahedronGeometry(size, 0);
      rock.deleteAttribute('normal');
      rock.deleteAttribute('uv');
      const rp = rock.attributes.position as THREE.BufferAttribute;
      for (let v = 0; v < rp.count; v++) {
        const k = 1 + 0.3 * valueNoise(rp.getX(v) * 1.4 + i, rp.getY(v) * 1.4 + seed, rp.getZ(v) * 1.4);
        rp.setXYZ(v, rp.getX(v) * k, rp.getY(v) * k * 0.6, rp.getZ(v) * k);
      }
      const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), u * 9));
      const m = new THREE.Matrix4().makeRotationFromQuaternion(turn);
      m.setPosition(q.clone().multiplyScalar(R + gg + size * 0.15));
      rock.applyMatrix4(m);
      parts.push(rock.index ? rock.toNonIndexed() : rock);
    }
  }
  const geo = mergeVertices(mergeGeometries(parts), 1e-3);
  geo.computeVertexNormals();
  return geo;
}

export class SkyArchView {
  readonly group = new THREE.Group();

  constructor(list: BoulderList, tex: TerrainTextures, ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'sky-arch';
    const mat = rockMaterial(tex);
    for (let k = 0; k + 1 < list.count; k++) {
      if (list.kind[k] !== KIND_ARCH || list.kind[k + 1] !== KIND_ARCH) continue;
      const a = new THREE.Vector3(list.pos[k * 3], list.pos[k * 3 + 1], list.pos[k * 3 + 2]).normalize();
      const b = new THREE.Vector3(list.pos[k * 3 + 3], list.pos[k * 3 + 4], list.pos[k * 3 + 5]).normalize();
      const gA = ground(a.x, a.y, a.z), gB = ground(b.x, b.y, b.z);
      const geo = archGeometry(a.clone().multiplyScalar(R + gA), b.clone().multiplyScalar(R + gB), gA, gB, list.liftCm[k] / 100, k * 7.3 + list.yaw[k], ground);
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = 'sky-arch';
      this.group.add(mesh);
      k++;
    }
  }
}

/** Triplanar cliff rock (the ground arrays' cliff layer), paler bands, moss on top, dark streaks down the sides. */
function rockMaterial(tex: TerrainTextures): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
  const layer = Math.max(0, tex.manifest.materials.findIndex((m: { name: string }) => m.name === 'cliff'));
  const tile = (tex.manifest.materials[layer]?.tileM ?? 4) * 2.2;
  const p: N = positionWorld.div(tile);
  const n: N = normalize(normalWorldGeometry);
  const bw0: N = pow(abs(n), vec3(4));
  const bw: N = bw0.div(bw0.x.add(bw0.y).add(bw0.z));
  const sampleC = (u: N): N => texture(tex.colour, u).depth(int(layer)).rgb;
  let colour: N = sampleC(vec2(p.z, p.y)).mul(bw.x).add(sampleC(vec2(p.x, p.z)).mul(bw.y)).add(sampleC(vec2(p.x, p.y)).mul(bw.z));
  const upDir: N = normalize(positionWorld);
  const facing: N = dot(n, upDir);
  const height: N = positionWorld.length();
  // Strata: paler and warmer bands every metre or so.
  const band: N = sin(height.mul(2.3)).mul(0.5).add(0.5);
  colour = colour.mul(mix(vec3(0.95, 0.72, 0.55), vec3(1.15, 0.92, 0.72), band));
  const moss: N = smoothstep(0.7, 0.97, facing);
  colour = mix(colour, vec3(0.2, 0.21, 0.09), moss.mul(0.45));
  // Dark water streaks down the steep sides.
  const streak: N = smoothstep(0.6, 0.95, sin(positionWorld.x.mul(1.7).add(positionWorld.z.mul(1.3))).mul(0.5).add(0.5)).mul(smoothstep(0.3, 0.0, abs(facing)));
  colour = colour.mul(float(1).sub(streak.mul(0.35)));
  mat.colorNode = colour;
  mat.name = 'sky-arch';
  return mat;
}
