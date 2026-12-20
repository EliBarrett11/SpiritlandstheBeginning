import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';

import type { Atmosphere } from './atmosphereGpu';
import { ATMO } from './atmosphere';
import { R } from './terrainMath';
import { seaTime } from './sea';
import { cubePos, pointIndex, spherifyInt } from '../sim/cube';
import { GRID_N } from '../sim/planetConstants';
import type { LakeSet } from '../sim/lakes';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose; the graph is checked when built. */
type N = any;
const {
  attribute, cameraPosition, clamp, dot, exp, float, length, mix, mx_noise_float, mx_noise_vec3, normalize, positionWorld,
  pow, reflect, smoothstep, transformNormalToView, vec3,
} = TSL as any;

/** Each grid cell is split this many times each way (a smoother shore and depth colour). */
const SUB = 3;
const S = GRID_N + 1;

/**
 * Step 65: the hill lakes drawn (render only; the rules carve them and keep each one's level, src/sim/lakes.ts). A
 * still sheet of water at the lake's own level over the cells it covers; the ground cuts its outline. Calm: no
 * swell, only fine wind ripples; greener and darker than the sea, clear at the edge and deepening to near black,
 * reflecting the sky with the sun's (and moon's) path on it. Rebuilt when a lake rises or drains.
 */
export class LakeWaterView {
  readonly group = new THREE.Group();
  private readonly meshes: (THREE.Mesh | null)[] = [];
  private readonly seen: number[] = [];
  private readonly mat: THREE.MeshPhysicalNodeMaterial;

  constructor(
    private readonly lakes: LakeSet,
    private readonly heights: Int32Array[],
    atmo: Atmosphere,
    private readonly ground: (x: number, y: number, z: number) => number,
  ) {
    this.group.name = 'lakes';
    this.mat = lakeMaterial(atmo);
    for (let n = 0; n < lakes.list.length; n++) {
      this.meshes.push(null);
      this.seen.push(-1);
    }
    this.update();
  }

  /** Rebuilds any lake whose water changed (cheap check every frame). */
  update(): void {
    for (let n = 0; n < this.lakes.list.length; n++) {
      const l = this.lakes.list[n];
      const sig = l.level * 4096 + l.points.length;
      if (sig === this.seen[n]) continue;
      this.seen[n] = sig;
      const old = this.meshes[n];
      if (old) {
        this.group.remove(old);
        old.geometry.dispose();
        this.meshes[n] = null;
      }
      if (l.level <= 0) continue;
      const geo = this.build(n);
      if (!geo) continue;
      const mesh = new THREE.Mesh(geo, this.mat);
      mesh.name = `lake-${n}`;
      mesh.receiveShadow = true;
      mesh.renderOrder = 5;
      this.group.add(mesh);
      this.meshes[n] = mesh;
    }
  }

  private build(n: number): THREE.BufferGeometry | null {
    const l = this.lakes.list[n];
    const ow = this.lakes.owner[l.face];
    const levelM = l.level / 100;
    const rad = R + levelM;
    // Cells whose four corners the lake holds (its water and the shore band round it): the shore lies inside them
    // and the ground hides the parts above the water. (A cell reaching past the band could hang the sheet in the
    // air over land falling away below the lake's level.)
    const cells: number[] = [];
    for (let j = 0; j < GRID_N; j++)
      for (let i = 0; i < GRID_N; i++) {
        const k = pointIndex(i, j);
        if (ow[k] === n + 1 && ow[k + 1] === n + 1 && ow[k + S] === n + 1 && ow[k + S + 1] === n + 1) cells.push(i, j);
      }
    if (!cells.length) return null;
    const corner = (i: number, j: number): THREE.Vector3 => {
      const s = spherifyInt(cubePos(l.face, i, j));
      return new THREE.Vector3(s[0], s[1], s[2]);
    };
    const pos: number[] = [];
    const depth: number[] = [];
    const idx: number[] = [];
    const vmap = new Map<number, number>();
    const d = new THREE.Vector3();
    const vert = (i: number, j: number, a: number, b: number): number => {
      // Shared sub-grid vertex key (cells share their edges).
      const gi = i * SUB + a, gj = j * SUB + b;
      const key = gj * (GRID_N * SUB + 1) + gi;
      const got = vmap.get(key);
      if (got !== undefined) return got;
      const u = a / SUB, v = b / SUB;
      const p00 = corner(i, j), p10 = corner(i + 1, j), p01 = corner(i, j + 1), p11 = corner(i + 1, j + 1);
      d.set(0, 0, 0)
        .addScaledVector(p00, (1 - u) * (1 - v))
        .addScaledVector(p10, u * (1 - v))
        .addScaledVector(p01, (1 - u) * v)
        .addScaledVector(p11, u * v)
        .normalize();
      const g = this.ground(d.x, d.y, d.z);
      const id = pos.length / 3;
      pos.push(d.x * rad, d.y * rad, d.z * rad);
      depth.push(levelM - g);
      vmap.set(key, id);
      return id;
    };
    for (let c = 0; c < cells.length; c += 2) {
      const i = cells[c], j = cells[c + 1];
      for (let b = 0; b < SUB; b++)
        for (let a = 0; a < SUB; a++) {
          const v00 = vert(i, j, a, b), v10 = vert(i, j, a + 1, b), v01 = vert(i, j, a, b + 1), v11 = vert(i, j, a + 1, b + 1);
          // Skip quads that are wholly well above the water (hidden in the ground anyway).
          if (depth[v00] < -0.6 && depth[v10] < -0.6 && depth[v01] < -0.6 && depth[v11] < -0.6) continue;
          idx.push(v00, v11, v10, v00, v01, v11);
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('lakeDepth', new THREE.Float32BufferAttribute(depth, 1));
    geo.setIndex(idx);
    // Outward-facing winding check: flip if the first triangle faces into the planet.
    if (idx.length >= 3) {
      const A = new THREE.Vector3().fromArray(pos, idx[0] * 3), B = new THREE.Vector3().fromArray(pos, idx[1] * 3), C = new THREE.Vector3().fromArray(pos, idx[2] * 3);
      const nrm = new THREE.Vector3().crossVectors(B.clone().sub(A), C.clone().sub(A));
      if (nrm.dot(A) < 0) for (let t = 0; t < idx.length; t += 3) { const x = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = x; }
      geo.setIndex(idx);
    }
    geo.computeBoundingSphere();
    void this.heights;
    return geo;
  }
}

/** Calm lake water: depth colour and clarity, fine ripples, sky reflection, sun and moon paths. */
function lakeMaterial(atmo: Atmosphere): THREE.MeshPhysicalNodeMaterial {
  const mat = new THREE.MeshPhysicalNodeMaterial();
  mat.name = 'lake';
  mat.specularIntensityNode = float(0);
  mat.transparent = true;
  mat.depthWrite = true;
  mat.blending = THREE.CustomBlending;
  mat.blendSrc = THREE.OneFactor;
  mat.blendDst = THREE.OneMinusSrcAlphaFactor;
  mat.blendSrcAlpha = THREE.OneFactor;
  mat.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  mat.userData.ownSkyReflection = true;

  const p: N = positionWorld;
  const up = normalize(p);
  const dist = length(p.sub(cameraPosition)).toVar('lakeDist');
  const view = normalize(cameraPosition.sub(p));
  const depth = attribute('lakeDepth', 'float').toVar('lakeDepthV');
  const t = seaTime;
  // Wind ripples: two small scales drifting slowly, fading with distance; cat's-paw patches of calmer and rougher water.
  const drift = vec3(0.21, 0.05, 0.17).mul(t);
  const paw = smoothstep(-0.25, 0.45, mx_noise_float(p.mul(0.06).add(drift.mul(0.3))));
  const r1 = mx_noise_vec3(p.mul(1.3).add(drift)).mul(float(1).sub(smoothstep(20, 80, dist))).mul(0.07);
  const r2 = mx_noise_vec3(p.mul(3.4).sub(drift.mul(1.9))).mul(float(1).sub(smoothstep(8, 30, dist))).mul(0.05);
  const ripple = r1.add(r2).mul(paw.mul(0.8).add(0.2));
  const nrm = normalize(up.sub(ripple.sub(up.mul(dot(ripple, up))))).toVar('lakeN');
  mat.normalNode = transformNormalToView(nrm);
  mat.roughnessNode = float(0.06).add(smoothstep(30, 200, dist).mul(0.08));
  mat.metalnessNode = float(0);

  const nv = clamp(dot(nrm, view), 0, 1);
  const fres = float(0.02).add(float(0.98).mul(pow(float(1).sub(nv), 5))).toVar('lakeF');
  const notF = float(1).sub(fres);
  // The ground under the water is already darkened and tinted through it (the ground shader measures its height
  // from the lake's level, like the sea bed); the surface adds only a little body in the deepest middle.
  const body = smoothstep(2.0, 7.0, depth).mul(0.55).toVar('lakeBody');
  mat.colorNode = vec3(0.012, 0.03, 0.022).mul(body).mul(notF);
  // The edge: the surface fades out over the last few centimetres where it meets the shore.
  const edge = smoothstep(-0.03, 0.05, depth);

  const refl = atmo.skyEnv(reflect(view.negate(), nrm), up);
  const sunDir = atmo.uSunDir;
  const hv = normalize(view.add(sunDir));
  const ndh = clamp(dot(nrm, hv), 0, 1);
  const wide = mix(float(320), float(60), smoothstep(40, 1500, dist));
  const path = exp(ndh.sub(1).mul(wide));
  const fSun = float(0.02).add(float(0.98).mul(pow(float(1).sub(clamp(dot(view, hv), 0, 1)), 5)));
  const sunUp = smoothstep(-0.05, 0.05, dot(up, sunDir));
  const sunCol = atmo.transmittanceAt(p, sunDir).mul(ATMO.sunIntensity).mul(vec3(1, 0.97, 0.9));
  const glint = sunCol.mul(path.mul(fSun).mul(3).mul(sunUp)).mul(0.5);
  const moonDir = atmo.uMoonDir;
  const hm = normalize(view.add(moonDir));
  const mPath = exp(clamp(dot(nrm, hm), 0, 1).sub(1).mul(wide.mul(0.8)));
  const moonOn = smoothstep(-0.02, 0.08, dot(up, moonDir)).mul(smoothstep(0.05, -0.12, dot(up, sunDir)));
  const moonGlint = vec3(0.62, 0.72, 0.9).mul(mPath.mul(moonOn).mul(0.25));
  mat.emissiveNode = refl.mul(fres).add(glint).add(moonGlint).mul(edge);
  mat.opacityNode = clamp(fres.add(notF.mul(body)), 0, 1).mul(edge);
  return mat;
}
