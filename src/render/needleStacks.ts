import * as THREE from 'three/webgpu';
import { abs, dot, int, mix, normalize, normalWorldGeometry, positionWorld, pow, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { R, valueNoise } from './terrainMath';
import type { TerrainTextures } from './terrainTextures';
import { KIND_NEEDLE, type BoulderList } from '../sim/boulders';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

const UPS = 40;
const AROUND = 14;

/**
 * Step 64j: the Needle Stacks drawn (render only; the rules place each pillar, src/sim/boulders.ts KIND_NEEDLE, and
 * keep canoes away from them). Each is a tall, slightly leaning column of pale layered rock rising from the sea bed
 * 16-32 m above the water: ledged strata, flat fractured faces, a wave-cut notch at the waterline, a dark wet band
 * above it and a cap of grass on top. One static mesh for the row; triplanar cliff rock.
 */
export class NeedleStacksView {
  readonly group = new THREE.Group();

  constructor(list: BoulderList, tex: TerrainTextures, ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'needle-stacks';
    const parts: THREE.BufferGeometry[] = [];
    for (let k = 0; k < list.count; k++) {
      if (list.kind[k] !== KIND_NEEDLE) continue;
      const up = new THREE.Vector3(list.pos[k * 3], list.pos[k * 3 + 1], list.pos[k * 3 + 2]).normalize();
      parts.push(pillar(up, list.diamCm[k] / 100, list.liftCm[k] / 100, k, ground));
    }
    if (!parts.length) return;
    const geo = mergeVertices(mergeGeometries(parts), 1e-3);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, rockMaterial(tex));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = 'needle-stacks';
    this.group.add(mesh);
  }
}

function pillar(up: THREE.Vector3, diam: number, tall: number, k: number, ground: (x: number, y: number, z: number) => number): THREE.BufferGeometry {
  const ref = Math.abs(up.y) < 0.99 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const ex = new THREE.Vector3().crossVectors(ref, up).normalize();
  const ez = new THREE.Vector3().crossVectors(ex, up);
  const bed = Math.min(-1, ground(up.x, up.y, up.z)) - 1.5;
  const bottom = bed, top = tall;
  // A gentle lean (up to 4 degrees) and a seed of its own.
  const la = k * 2.399, lean = 0.01 + 0.07 * (0.5 + 0.5 * Math.sin(k * 7.1));
  const leanDir = ex.clone().multiplyScalar(Math.cos(la)).addScaledVector(ez, Math.sin(la));
  const pos = new Float32Array((UPS + 1) * (AROUND + 1) * 3 + 3);
  const c = new THREE.Vector3(), v = new THREE.Vector3();
  const r0 = diam / 2;
  for (let a = 0; a <= UPS; a++) {
    const s = a / UPS;
    const y = bottom + (top - bottom) * s;
    c.copy(up).multiplyScalar(R + y).addScaledVector(leanDir, Math.max(0, y) * lean);
    // Wider below the water, narrowing upward; a notch the waves cut at the waterline; a flat-ish top.
    const taper = 1.15 - 0.35 * Math.max(0, y) / tall;
    const notch = 1 - 0.18 * Math.exp(-((y - 0.6) * (y - 0.6)) / 0.8);
    const layer = y / 2.1 + 0.3 * valueNoise(k, y * 0.2, 3.3);
    const ledge = 1 + 0.1 * Math.pow(1 - (layer - Math.floor(layer)), 3);
    // A flat, broken-off top (the last ring only pulls in a little, like a weathered edge).
    const cap = a === UPS ? 0.9 : 1;
    for (let b = 0; b <= AROUND; b++) {
      const t = (b / AROUND) * Math.PI * 2;
      const facet = 1 + 0.2 * valueNoise(Math.round(t * 1.2) + k * 3, Math.round(y / 3), 7.7);
      const lump = 1 + 0.12 * valueNoise(Math.cos(t) * 1.3 + k, y * 0.3, Math.sin(t) * 1.3);
      const rr = r0 * taper * notch * ledge * cap * facet * lump;
      v.copy(c).addScaledVector(ex, Math.cos(t) * rr).addScaledVector(ez, Math.sin(t) * rr);
      const o = (a * (AROUND + 1) + b) * 3;
      pos[o] = v.x; pos[o + 1] = v.y; pos[o + 2] = v.z;
    }
  }
  // The top's middle point (a lid).
  const lid = (UPS + 1) * (AROUND + 1);
  c.copy(up).multiplyScalar(R + top + 0.05 + 0.4 * (0.5 + 0.5 * Math.sin(k * 3.3))).addScaledVector(leanDir, top * lean);
  pos[lid * 3] = c.x; pos[lid * 3 + 1] = c.y; pos[lid * 3 + 2] = c.z;
  const idx: number[] = [];
  for (let a = 0; a < UPS; a++)
    for (let b = 0; b < AROUND; b++) {
      const i0 = a * (AROUND + 1) + b, i1 = i0 + 1, i2 = i0 + AROUND + 1, i3 = i2 + 1;
      idx.push(i0, i2, i1, i1, i2, i3);
    }
  for (let b = 0; b < AROUND; b++) {
    const i0 = UPS * (AROUND + 1) + b;
    idx.push(i0, lid, i0 + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return geo.toNonIndexed();
}

/** Pale layered rock (the ground arrays' cliff layer), a dark wet band at the waterline, grass on the flat top. */
function rockMaterial(tex: TerrainTextures): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
  const layer = Math.max(0, tex.manifest.materials.findIndex((m: { name: string }) => m.name === 'cliff'));
  const tile = (tex.manifest.materials[layer]?.tileM ?? 4) * 1.6;
  const p: N = positionWorld.div(tile);
  const n: N = normalize(normalWorldGeometry);
  const bw0: N = pow(abs(n), vec3(4));
  const bw: N = bw0.div(bw0.x.add(bw0.y).add(bw0.z));
  const sampleC = (u: N): N => texture(tex.colour, u).depth(int(layer)).rgb;
  let colour: N = sampleC(vec2(p.z, p.y)).mul(bw.x).add(sampleC(vec2(p.x, p.z)).mul(bw.y)).add(sampleC(vec2(p.x, p.y)).mul(bw.z));
  const upDir: N = normalize(positionWorld);
  const height: N = positionWorld.length().sub(R);
  const band: N = height.mul(2.9).sin().mul(0.5).add(0.5);
  colour = colour.mul(mix(vec3(0.92, 0.9, 0.86), vec3(1.1, 1.06, 1.0), band));
  // Wet and dark from the sea bed up to about 2 m above the water, with a green-black weed line at the water.
  colour = mix(colour, colour.mul(vec3(0.32, 0.33, 0.3)), smoothstep(2.4, 0.6, height));
  colour = mix(colour, vec3(0.06, 0.08, 0.05), smoothstep(0.9, 0.2, abs(height.sub(0.3))).mul(0.6));
  // Grass where the top faces up.
  const grass: N = smoothstep(0.75, 0.95, dot(n, upDir)).mul(smoothstep(4, 8, height));
  colour = mix(colour, vec3(0.2, 0.3, 0.1), grass);
  mat.colorNode = colour;
  mat.name = 'needle-stacks';
  return mat;
}
