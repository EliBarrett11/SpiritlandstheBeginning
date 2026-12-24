import { terrainKinds } from './terrainKinds';
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';

import type { Atmosphere } from './atmosphereGpu';
import { ATMO } from './atmosphere';
import { shareAt } from './weatherKinds';
import { fallAt, moonShade, rainRings, skyShade, sunShade } from './weather';
import { R } from './terrainMath';
import { seaTime } from './sea';
import { cubePos, pointIndex, spherifyInt } from '../sim/cube';
import { GRID_N } from '../sim/planetConstants';
import type { LakeSet } from '../sim/lakes';
import { RIVER_OWNER, type River } from '../sim/rivers';
import type { FrozenWater } from '../sim/tundra';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose; the graph is checked when built. */
type N = any;
const {
  abs, attribute, cameraPosition, clamp, fract, max, dot, exp, float, length, mix, mx_noise_float, mx_noise_vec3, normalize, positionWorld,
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
  private iceSeen = -1;

  constructor(
    private readonly lakes: LakeSet,
    private readonly heights: Int32Array[],
    atmo: Atmosphere,
    private readonly ground: (x: number, y: number, z: number) => number,
    private readonly rivers: readonly River[] = [],
    /** Step 86: the Frostmoor's frozen water (null on a planet without tundra): drawn as ice, open where cracked. */
    private readonly ice: FrozenWater | null = null,
  ) {
    this.group.name = 'lakes';
    this.mat = lakeMaterial(atmo);
    for (let n = 0; n < lakes.list.length + rivers.length; n++) {
      this.meshes.push(null);
      this.seen.push(-1);
    }
    this.update();
  }

  /** Rebuilds any lake (or river) whose water changed (cheap check every frame). */
  update(): void {
    const nl = this.lakes.list.length;
    // Step 86: a crack or a refreeze redraws every piece of water (rare).
    if (this.ice && this.ice.version !== this.iceSeen) {
      this.iceSeen = this.ice.version;
      this.seen.fill(-1);
    }
    for (let n = 0; n < nl + this.rivers.length; n++) {
      const lake = n < nl ? this.lakes.list[n] : null;
      const river = lake ? null : this.rivers[n - nl];
      const sig = lake ? lake.level * 4096 + lake.points.length : (river as River).points.length;
      if (sig === this.seen[n]) continue;
      this.seen[n] = sig;
      const old = this.meshes[n];
      if (old) {
        this.group.remove(old);
        old.geometry.dispose();
        this.meshes[n] = null;
      }
      // (Step 93: the Ember Caldera's lava is drawn by the Ashlands landmarks, not as water.)
      if (lake && (lake.level <= 0 || lake.lava)) continue;
      const geo = lake ? this.build(lake.face, n + 1) : this.build((river as River).face, RIVER_OWNER + n - nl, river);
      if (!geo) continue;
      const mesh = new THREE.Mesh(geo, this.mat);
      mesh.name = lake ? `lake-${n}` : `river-${n - nl}`;
      mesh.receiveShadow = true;
      mesh.renderOrder = 5;
      this.group.add(mesh);
      this.meshes[n] = mesh;
    }
  }

  private build(face: number, id: number, river: River | null = null): THREE.BufferGeometry | null {
    const l = { face };
    const ow = this.lakes.owner[face];
    const lv = this.lakes.level[face];
    const n = id - 1;
    // Cells whose four corners the lake holds (its water and the shore band round it): the shore lies inside them
    // and the ground hides the parts above the water. (A cell reaching past the band could hang the sheet in the
    // air over land falling away below the lake's level.)
    const cells: number[] = [];
    for (let j = 0; j < GRID_N; j++)
      for (let i = 0; i < GRID_N; i++) {
        const k = pointIndex(i, j);
        if (ow[k] !== n + 1 || ow[k + 1] !== n + 1 || ow[k + S] !== n + 1 || ow[k + S + 1] !== n + 1) continue;
        // Step 68: a waterfall's cells (the level drops metres across them) are left to the falling sheet.
        if (river && Math.max(lv[k], lv[k + 1], lv[k + S], lv[k + S + 1]) - Math.min(lv[k], lv[k + 1], lv[k + S], lv[k + S + 1]) > 200) continue;
        cells.push(i, j);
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
    const d = new THREE.Vector3(), eu = new THREE.Vector3(), ev = new THREE.Vector3(), fl = new THREE.Vector3();
    const flow: number[] = [];
    const frozen: number[] = [];
    const ice = this.ice;
    const iceAt = (k: number): number => (ice && ice.frozen(face, k) ? 1 : 0);
    const linePts = river ? river.path.map((k) => { const c = spherifyInt(cubePos(face, k % S, (k / S) | 0)); return new THREE.Vector3(c[0], c[1], c[2]).normalize(); }) : [];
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
      // The water level here (m): the held corners' levels blended (a river's slopes along its run).
      const k = pointIndex(i, j);
      const L00 = lv[k] / 100, L10 = lv[k + 1] / 100, L01 = lv[k + S] / 100, L11 = lv[k + S + 1] / 100;
      const levelM = L00 * (1 - u) * (1 - v) + L10 * u * (1 - v) + L01 * (1 - u) * v + L11 * u * v;
      const g = this.ground(d.x, d.y, d.z);
      const vid = pos.length / 3;
      const rad = R + levelM;
      pos.push(d.x * rad, d.y * rad, d.z * rad);
      depth.push(levelM - g);
      frozen.push(ice ? iceAt(k) * (1 - u) * (1 - v) + iceAt(k + 1) * u * (1 - v) + iceAt(k + S) * (1 - u) * v + iceAt(k + S + 1) * u * v : 0);
      // Flow: down the water's slope, faster where it falls faster (still water: none).
      const du = (L10 - L00) * (1 - v) + (L11 - L01) * v, dv = (L01 - L00) * (1 - u) + (L11 - L10) * u;
      eu.subVectors(p10, p00).normalize();
      ev.subVectors(p01, p00).normalize();
      fl.set(0, 0, 0).addScaledVector(eu, -du).addScaledVector(ev, -dv);
      const fall = fl.length();
      if (fall > 1e-4) fl.multiplyScalar((0.6 + Math.min(2.6, fall * 9)) / fall);
      if (river) {
        // A river runs down its line even on its level reaches: the direction of the nearest stretch, faster where
        // the water falls.
        let best = 0, bd = Infinity;
        for (let m = 0; m < linePts.length; m++) {
          const q = linePts[m].distanceToSquared(d);
          if (q < bd) { bd = q; best = m; }
        }
        const a = Math.min(best, linePts.length - 2);
        fl.subVectors(linePts[a + 1], linePts[a]);
        fl.addScaledVector(d, -fl.dot(d)).normalize();
        const drop = (river.surface[a] - river.surface[a + 1]) / 100;
        fl.multiplyScalar(0.8 + Math.min(2.4, drop));
      }
      flow.push(fl.x, fl.y, fl.z);
      vmap.set(key, vid);
      return vid;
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
    geo.setAttribute('waterFlow', new THREE.Float32BufferAttribute(flow, 3));
    geo.setAttribute('iceFrozen', new THREE.Float32BufferAttribute(frozen, 1));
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
  // Step 66: running water (rivers): ripples carried down the flow (two staggered phases of a flow map, so the
  // pattern never smears), rougher where it runs fast, with streaks of foam on the fast stretches.
  const flowV = attribute('waterFlow', 'vec3');
  const speed = length(flowV).toVar('flowSpeed');
  const ph1 = fract(t.mul(0.4)), ph2 = fract(t.mul(0.4).add(0.5));
  const blend = abs(ph1.mul(2).sub(1));
  const pa = p.sub(flowV.mul(ph1.mul(2.5))), pb = p.sub(flowV.mul(ph2.mul(2.5))).add(vec3(3.1, 1.7, 5.3));
  const run = smoothstep(0.05, 0.6, speed);
  const fr1 = mix(mx_noise_vec3(pa.mul(1.6)), mx_noise_vec3(pb.mul(1.6)), blend).mul(float(1).sub(smoothstep(20, 80, dist))).mul(0.12);
  const ripple = mix(r1.add(r2).mul(paw.mul(0.8).add(0.2)), fr1.add(r2.mul(0.6)), run);
  const streakN = mix(mx_noise_float(pa.mul(vec3(0.9, 0.9, 0.9))), mx_noise_float(pb.mul(0.9)), blend);
  const foam = smoothstep(0.35, 0.75, streakN).mul(smoothstep(1.0, 2.6, speed)).mul(0.55).toVar('riverFoam');
  // Step 86: frozen water (Frostmoor): ice instead (no ripples, no flow, no foam; see below).
  const iceW = smoothstep(0.3, 0.8, attribute('iceFrozen', 'float')).toVar('iceW');
  const notIce = float(1).sub(iceW);
  // Step 101: rings where rain falls.
  const rings = rainRings(p, t).mul(fallAt(p)).mul(shareAt(up, length(p).sub(R)).rain).mul(smoothstep(50, 18, dist)).mul(0.22).mul(notIce);
  const nrm = normalize(up.add(rings.sub(up.mul(dot(rings, up)))).sub(ripple.mul(notIce).sub(up.mul(dot(ripple.mul(notIce), up))))).toVar('lakeN');
  mat.normalNode = transformNormalToView(nrm);
  mat.roughnessNode = mix(float(0.06).add(smoothstep(30, 200, dist).mul(0.08)), float(0.32), iceW);
  mat.metalnessNode = float(0);

  const nv = clamp(dot(nrm, view), 0, 1);
  const fres = float(0.02).add(float(0.98).mul(pow(float(1).sub(nv), 5))).toVar('lakeF');
  const notF = float(1).sub(fres);
  // The ground under the water is already darkened and tinted through it (the ground shader measures its height
  // from the lake's level, like the sea bed); the surface adds only a little body in the deepest middle.
  // (A river is shallow: it gets a little more body of its own, so the running water reads against its bed.)
  let body: N = max(smoothstep(2.0, 7.0, depth).mul(0.55), run.mul(smoothstep(0.05, 1.0, depth)).mul(0.42)).toVar('lakeBody');
  let bodyCol: N = mix(vec3(0.012, 0.03, 0.022), vec3(0.03, 0.075, 0.07), run);
  // Step 79: oasis water in the desert is a clear jade.
  const kinds = terrainKinds();
  if (kinds?.hasDesert) bodyCol = mix(bodyCol, vec3(0.012, 0.075, 0.055), kinds.sample(up).desert);
  // Step 82: jungle rivers and lagoons are tea-brown.
  if (kinds?.hasJungle) bodyCol = mix(bodyCol, vec3(0.045, 0.03, 0.012), kinds.sample(up).jungle);
  // Step 84: savanna waterholes and rivers are a muddy olive-brown.
  if (kinds?.hasSavanna) bodyCol = mix(bodyCol, vec3(0.06, 0.05, 0.02), kinds.sample(up).savanna);
  // Step 90: fen pools and streams are black peat water.
  if (kinds?.hasMire) bodyCol = mix(bodyCol, vec3(0.014, 0.012, 0.006), kinds.sample(up).mire);
  // Step 92: the Ashlands' warm pools are milky blue-green with minerals: cloudy a little way down.
  if (kinds?.hasAsh) {
    const aw = kinds.sample(up).ash;
    bodyCol = mix(bodyCol, vec3(0.13, 0.3, 0.28), aw);
    body = max(body, aw.mul(smoothstep(0.02, 0.6, depth)).mul(0.82));
  }
  // Step 94: Emberleaf's streams and pools are clear amber, stained by the leaves.
  if (kinds?.hasEmber) bodyCol = mix(bodyCol, vec3(0.085, 0.042, 0.009), kinds.sample(up).ember);
  // Step 96: Stonecrown's tarns are milky glacier blue: cloudy a hand's depth down. (Its streams run clearer.)
  if (kinds?.hasStone) {
    const cw = kinds.sample(up).stone;
    bodyCol = mix(bodyCol, vec3(0.12, 0.31, 0.36), cw);
    body = max(body, cw.mul(smoothstep(0.02, 0.6, depth)).mul(0.82));
  }
  const waterCol = mix(bodyCol.mul(body).mul(notF), vec3(0.8, 0.82, 0.8), foam);
  // Ice: dark green-blue clear ice with white air bubbles and frost patches, long thin white cracks, greyer and
  // frostier towards the shore.
  const crackN = abs(mx_noise_float(p.mul(0.16).add(vec3(2.1, 7.3, 4.4)))).toVar('iceCrack');
  const crack2 = abs(mx_noise_float(p.mul(0.45).add(vec3(5.2, 1.4, 8.8))));
  const cracks = max(smoothstep(0.035, 0.0, crackN), smoothstep(0.03, 0.0, crack2).mul(0.6)).mul(float(1).sub(smoothstep(25, 90, dist)));
  const frost = smoothstep(0.15, 0.6, mx_noise_float(p.mul(0.09).add(vec3(9.1, 3.3, 0.6))).add(smoothstep(1.2, 0.1, depth).mul(0.8)));
  const bubbles = smoothstep(0.72, 0.8, mx_noise_float(p.mul(2.2))).mul(0.5).mul(float(1).sub(smoothstep(8, 30, dist)));
  const iceCol = mix(vec3(0.035, 0.085, 0.095), vec3(0.62, 0.68, 0.72), clamp(frost.mul(0.55).add(cracks).add(bubbles), 0, 1)).toVar('iceCol');
  mat.colorNode = mix(waterCol, iceCol, iceW);
  const foamW = foam.mul(notIce);
  // The edge: the surface fades out over the last few centimetres where it meets the shore.
  const edge = smoothstep(-0.03, 0.05, depth);

  const refl = atmo.skyEnv(reflect(view.negate(), nrm), up).mul(skyShade()); // step 100: greyer under a weather front
  const sunDir = atmo.uSunDir;
  const hv = normalize(view.add(sunDir));
  const ndh = clamp(dot(nrm, hv), 0, 1);
  const wide = mix(float(320), float(60), smoothstep(40, 1500, dist));
  const path = exp(ndh.sub(1).mul(wide));
  const fSun = float(0.02).add(float(0.98).mul(pow(float(1).sub(clamp(dot(view, hv), 0, 1)), 5)));
  const sunUp = smoothstep(-0.05, 0.05, dot(up, sunDir));
  const sunCol = atmo.transmittanceAt(p, sunDir).mul(ATMO.sunIntensity).mul(vec3(1, 0.97, 0.9)).mul(sunShade());
  const glint = sunCol.mul(path.mul(fSun).mul(3).mul(sunUp)).mul(0.5);
  const moonDir = atmo.uMoonDir;
  const hm = normalize(view.add(moonDir));
  const mPath = exp(clamp(dot(nrm, hm), 0, 1).sub(1).mul(wide.mul(0.8)));
  const moonOn = smoothstep(-0.02, 0.08, dot(up, moonDir)).mul(smoothstep(0.05, -0.12, dot(up, sunDir)));
  const moonGlint = vec3(0.62, 0.72, 0.9).mul(mPath.mul(moonOn).mul(0.25)).mul(moonShade());
  mat.emissiveNode = refl.mul(fres).mul(mix(float(1), float(0.45), iceW)).add(glint.add(moonGlint).mul(mix(float(1), float(0.25), iceW))).mul(edge);
  mat.opacityNode = mix(clamp(fres.add(notF.mul(body)).add(foamW), 0, 1), float(0.97), iceW).mul(edge);
  return mat;
}
