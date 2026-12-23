import * as THREE from 'three/webgpu';
import { atan, dot, mix, positionWorld, sin, smoothstep, vec3 } from 'three/tsl';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { R, valueNoise } from './terrainMath';
import { isElder, type TreeList } from '../sim/trees';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

/** How high the thick trunk is drawn (m): the batch pine's crown starts about here at the Old Giant's size. */
const TRUNK_H = 22;

/**
 * Step 64h: the Old Giant's trunk and roots (render only; the tree itself is drawn by the tree batches, scaled up and widened,
 * and its roots' obstacle is in the rules, src/sim/boulders.ts KIND_OLD_GIANT). Eight to ten great buttress roots
 * run from high on the trunk down and out over the ground, 4-6 m long, tall and thin in section, gnarled, the far
 * ends sinking into the soil. One static mesh, bark-brown with darker grain.
 */
export class OldGiantView {
  readonly group = new THREE.Group();

  constructor(list: TreeList, ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'old-giant';
    const k = list.old;
    if (k < 0 || isElder(list)) return; // (step 95: the Crimson Elder is drawn whole by the trees)
    const up = new THREE.Vector3(list.pos[k * 3], list.pos[k * 3 + 1], list.pos[k * 3 + 2]).normalize();
    const ref = Math.abs(up.y) < 0.99 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const ex = new THREE.Vector3().crossVectors(ref, up).normalize();
    const ez = new THREE.Vector3().crossVectors(ex, up);
    const parts: THREE.BufferGeometry[] = [];
    const roots = 8 + (k % 3);
    const ALONG = 16, AROUND = 10;
    for (let r = 0; r < roots; r++) {
      const a0 = (r / roots) * Math.PI * 2 + 0.35 * Math.sin(r * 12.9898 + k);
      const reach = 4.5 + 2.5 * (0.5 + 0.5 * Math.sin(r * 78.233 + k * 3.1));
      const pos = new Float32Array((ALONG + 1) * (AROUND + 1) * 3);
      const c = new THREE.Vector3(), q = new THREE.Vector3(), out = new THREE.Vector3(), side = new THREE.Vector3();
      for (let a = 0; a <= ALONG; a++) {
        const s = a / ALONG;
        // The root wanders a little sideways as it runs out.
        const ang = a0 + 0.18 * Math.sin(s * 5 + r);
        out.copy(ex).multiplyScalar(Math.cos(ang)).addScaledVector(ez, Math.sin(ang));
        side.crossVectors(up, out).normalize();
        const d = 0.6 + reach * s;
        q.copy(up).multiplyScalar(R).addScaledVector(out, d).normalize();
        const g = ground(q.x, q.y, q.z);
        // High on the trunk at first (about 2.6 m), curving down to the ground and under it at the end.
        const y = 2.6 * Math.pow(1 - s, 1.8) - 0.35 * s - 0.9 * s * s * s;
        c.copy(q).multiplyScalar(R + g + y);
        const rad = 0.22 + 1.1 * Math.pow(1 - s, 1.2);
        for (let b = 0; b <= AROUND; b++) {
          const t = (b / AROUND) * Math.PI * 2;
          const lump = 1 + 0.18 * valueNoise(c.x * 0.9 + r, c.y * 0.9, c.z * 0.9 + t);
          // A thick, rounded root, a little taller than wide.
          const v = c.clone().addScaledVector(side, Math.cos(t) * rad * 0.8 * lump).addScaledVector(q, Math.sin(t) * rad * 0.85 * lump);
          const o = (a * (AROUND + 1) + b) * 3;
          pos[o] = v.x; pos[o + 1] = v.y; pos[o + 2] = v.z;
        }
      }
      const idx: number[] = [];
      for (let a = 0; a < ALONG; a++)
        for (let b = 0; b < AROUND; b++) {
          const i0 = a * (AROUND + 1) + b, i1 = i0 + 1, i2 = i0 + AROUND + 1, i3 = i2 + 1;
          // This ring turns the other way round the root's direction than the trunk's: faces wound to match.
          idx.push(i0, i1, i2, i1, i3, i2);
        }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setIndex(idx);
      parts.push(geo.toNonIndexed());
    }
    // The trunk: a massive, furrowed column round the batch pine's own thin trunk, 3.4 m across at the foot,
    // narrowing to about 1.3 m where the crown begins (TRUNK_H), with a slow twist and big burls.
    {
      const H = TRUNK_H, UPS = 28, ARC = 24;
      const g0 = ground(up.x, up.y, up.z);
      const pos = new Float32Array((UPS + 1) * (ARC + 1) * 3);
      for (let a = 0; a <= UPS; a++) {
        const s = a / UPS;
        const y = -0.6 + (H + 0.6) * s;
        const rad = 0.42 + 1.28 * Math.pow(1 - s, 1.4);
        const twist = s * 1.1;
        for (let b = 0; b <= ARC; b++) {
          const t = (b / ARC) * Math.PI * 2;
          const furrow = 1 - 0.07 * Math.pow(0.5 + 0.5 * Math.sin(t * 7 + twist * 4 + 0.8 * Math.sin(y * 0.4 + t * 3)), 3);
          const burl = 1 + 0.16 * valueNoise(Math.cos(t) * 1.4 + k, y * 0.35, Math.sin(t) * 1.4);
          const rr = rad * furrow * burl;
          const v = up.clone().multiplyScalar(R + g0 + y).addScaledVector(ex, Math.cos(t + twist) * rr).addScaledVector(ez, Math.sin(t + twist) * rr);
          const o = (a * (ARC + 1) + b) * 3;
          pos[o] = v.x; pos[o + 1] = v.y; pos[o + 2] = v.z;
        }
      }
      const idx: number[] = [];
      for (let a = 0; a < UPS; a++)
        for (let b = 0; b < ARC; b++) {
          const i0 = a * (ARC + 1) + b, i1 = i0 + 1, i2 = i0 + ARC + 1, i3 = i2 + 1;
          idx.push(i0, i2, i1, i1, i2, i3);
        }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setIndex(idx);
      parts.push(geo.toNonIndexed());
    }
    const geo = mergeVertices(mergeGeometries(parts), 1e-3);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, barkMaterial(up, ex, ez, R + ground(up.x, up.y, up.z)));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = 'old-giant-roots';
    this.group.add(mesh);
  }
}

/**
 * Old bark in the tree's own frame (up, ex, ez; its foot at radius base): deep furrows running up the trunk and down
 * the roots, grey-brown low down, warming to the pine's orange where the trunk meets the crown; moss near the ground.
 */
function barkMaterial(up: THREE.Vector3, ex: THREE.Vector3, ez: THREE.Vector3, base: number): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  const p: N = positionWorld;
  const U: N = vec3(up.x, up.y, up.z), X: N = vec3(ex.x, ex.y, ex.z), Z: N = vec3(ez.x, ez.y, ez.z);
  const h: N = dot(p, U).sub(base);
  const ang: N = atan(dot(p, Z), dot(p, X));
  const grain: N = sin(ang.mul(11).add(sin(h.mul(0.45).add(ang.mul(3))).mul(1.2))).mul(0.5).add(0.5);
  const furrow: N = smoothstep(0.5, 0.95, grain);
  const low: N = mix(vec3(0.38, 0.28, 0.2), vec3(0.15, 0.1, 0.07), furrow);
  const high: N = mix(vec3(0.52, 0.3, 0.19), vec3(0.22, 0.12, 0.08), furrow);
  let colour: N = mix(low, high, smoothstep(TRUNK_H * 0.45, TRUNK_H, h));
  colour = mix(colour, vec3(0.17, 0.2, 0.08), smoothstep(1.2, 0.0, h).mul(0.45));
  mat.colorNode = colour;
  mat.name = 'old-giant-bark';
  return mat;
}
