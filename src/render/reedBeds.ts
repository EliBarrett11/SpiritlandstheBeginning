import * as THREE from 'three/webgpu';
import { KeptTextureLoader } from './keptTexture';
import { attribute, float, mix, normalize, positionLocal, positionWorld, sin, texture, transformNormalToView, uv, vec2, vec3 } from 'three/tsl';
import { R } from './terrainMath';
import { seaTime } from './sea';
import { cubePos, spherifyInt } from '../sim/cube';
import { FACE_POINTS, GRID_N } from '../sim/planetConstants';
import { cutDepth } from './cutDepth';
import type { ReedBeds } from '../sim/reeds';
import type { LakeSet } from '../sim/lakes';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;

const S = GRID_N + 1;
/** Clumps per reed point (a point is a 3 m cell). */
const PER_POINT = 7;

/**
 * Step 69: reed beds drawn (render only; the rules choose the points, src/sim/reeds.ts). Each point gets a few clumps
 * of the four T9 waterside plants (reeds with seed plumes, bulrushes, rushes, sedge), two crossed cards each, rooted on
 * the bed and standing about chest high out of the water, swaying a little in the wind. One instanced mesh.
 */
export class ReedBedView {
  readonly group = new THREE.Group();

  /** Step 86: `cold` (the Frostmoor weight at a grid point, 0..1) turns the reeds there to dead winter straw. */
  constructor(reeds: ReedBeds, lakes: LakeSet, ground: (x: number, y: number, z: number) => number, cold: (face: number, s: number, t: number) => number = () => 0) {
    this.group.name = 'reeds';
    const n = reeds.points.length * PER_POINT;
    if (!n) return;
    // Two crossed cards, 1 x 1, standing on their bottom edge.
    const card = (turn: number): THREE.BufferGeometry => {
      const g = new THREE.PlaneGeometry(1, 1);
      g.translate(0, 0.5, 0);
      g.rotateY(turn);
      return g;
    };
    const a = card(0), b = card(Math.PI / 2);
    const geo = new THREE.BufferGeometry();
    const pos = [...(a.attributes.position.array as Float32Array), ...(b.attributes.position.array as Float32Array)];
    const uvs = [...(a.attributes.uv.array as Float32Array), ...(b.attributes.uv.array as Float32Array)];
    const ia = [...(a.index as THREE.BufferAttribute).array];
    const idx = [...ia, ...ia.map((i) => i + 4)];
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    const variant = new Float32Array(n), phase = new Float32Array(n), straw = new Float32Array(n);
    geo.setAttribute('iVar', new THREE.InstancedBufferAttribute(variant, 1));
    geo.setAttribute('iStraw', new THREE.InstancedBufferAttribute(straw, 1));
    geo.setAttribute('iPhase', new THREE.InstancedBufferAttribute(phase, 1));

    const map = new KeptTextureLoader().load(`${import.meta.env.BASE_URL}textures/landmarks/reeds.png`);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.85, metalness: 0, alphaTest: 0.3 });
    const v: N = attribute('iVar', 'float');
    const ph: N = attribute('iPhase', 'float');
    const st: N = uv();
    // The 2 x 2 atlas: plant v in cell (v mod 2, v div 2), top row first.
    const cx: N = v.mod(2), cy: N = v.div(2).floor();
    const auv: N = vec2(cx.add(st.x).mul(0.5), float(1).sub(cy.mul(0.5)).sub(float(1).sub(st.y).mul(0.5)));
    const col: N = texture(map, auv);
    // (Winter straw: the colour's brightness in a pale tan, a touch of the green left.)
    const lum: N = col.r.mul(0.3).add(col.g.mul(0.55)).add(col.b.mul(0.15));
    mat.colorNode = mix(col.rgb.mul(0.9), vec3(0.78, 0.66, 0.48).mul(lum.mul(1.25)).add(col.rgb.mul(0.08)), attribute('iStraw', 'float'));
    mat.opacityNode = col.a;
    // Sway: the tops lean with the wind, the roots stay.
    const sway: N = sin(seaTime.mul(1.7).add(ph)).mul(0.07).add(sin(seaTime.mul(3.1).add(ph.mul(1.7))).mul(0.025)).mul(st.y.mul(st.y));
    mat.positionNode = positionLocal.add(vec3(sway, 0, sway.mul(0.6)));
    // Lit like grass: the normal is the planet's up (no dark backs on the thin cards).
    mat.normalNode = transformNormalToView(normalize(positionWorld));
    mat.name = 'reeds';
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.name = 'reed-beds';
    cutDepth(mesh, col.a.greaterThan(0.3));
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    const up = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
    const spin = new THREE.Quaternion();
    let c = 0;
    for (const pt of reeds.points) {
      const f = Math.trunc(pt / FACE_POINTS), k = pt % FACE_POINTS;
      const s = spherifyInt(cubePos(f, k % S, (k / S) | 0));
      up.set(s[0], s[1], s[2]).normalize();
      t1.set(0, 0, 1).cross(up);
      if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0).cross(up);
      t1.normalize();
      t2.crossVectors(up, t1);
      const water = Math.max(0, lakes.level[f][k] / 100);
      const dead = Math.min(1, cold(f, k % S, (k / S) | 0) * 1.6);
      for (let i = 0; i < PER_POINT; i++, c++) {
        const h1 = hash(pt * 7.1 + i * 13.7), h2 = hash(pt * 3.3 + i * 5.9), h3 = hash(pt * 11.9 + i * 2.3);
        // (Jittered up to 1.8 m round the point: offsets in metres over the radius, on the unit sphere.)
        p.copy(up).addScaledVector(t1, ((h1 - 0.5) * 3.6) / R).addScaledVector(t2, ((h2 - 0.5) * 3.6) / R).normalize();
        // (Rooted no deeper than a metre under the water: a clump jittered over the deep channel stays near the edge.)
        const g = Math.max(ground(p.x, p.y, p.z), water - 1);
        const top = Math.max(g, water) + 1.5 + 0.9 * h3;
        const base = g - 0.05;
        p.multiplyScalar(R + base);
        q.setFromUnitVectors(Y, up);
        spin.setFromAxisAngle(Y, h1 * Math.PI * 2);
        q.multiply(spin);
        const w = 2.0 + 1.0 * h2;
        sc.set(w, top - base, w);
        m.compose(p, q, sc);
        mesh.setMatrixAt(c, m);
        // Mostly tall reeds and bulrushes; rushes and sedge here and there.
        variant[c] = h3 < 0.4 ? 0 : h3 < 0.7 ? 1 : h3 < 0.85 ? 2 : 3;
        phase[c] = h1 * 6.283;
        straw[c] = dead;
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    this.group.add(mesh);
  }
}

function hash(x: number): number {
  const s = Math.sin(x * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}
