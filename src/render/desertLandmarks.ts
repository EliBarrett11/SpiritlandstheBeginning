import * as THREE from 'three/webgpu';
import { KeptTextureLoader } from './keptTexture';
import { attribute, float, fract, length, mix, sin, smoothstep, texture, uv, vec2, vec3 } from 'three/tsl';
import { R, valueNoise } from './terrainMath';
import { cubePos, spherifyInt } from '../sim/cube';
import { GRID_N } from '../sim/planetConstants';
import { SINGING_DUNE, type DesertShapes } from '../sim/desert';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;

/** Crystal clusters per salt pan; sand wisps blowing off the Singing Dune's crest. */
const CRYSTALS = 70;
const WISPS = 90;
const WISP_LIFE = 4.5;
const CELL_M = ((Math.PI / 2) * R) / GRID_N;

/**
 * Step 87: the desert's landmarks drawn (render only; the rules shape the ground, src/sim/desert.ts).
 *  - Salt pans: a skin of cracked white salt crust (the T10 salt) over each pan's flat floor, fading out ragged at its
 *    rim, with clusters of small white salt crystals scattered over it, thickest toward the edge.
 *  - The Singing Dune: thin veils of sand streaming off its crest downwind, all the time (the wind that makes it hum).
 */
export class DesertLandmarksView {
  readonly group = new THREE.Group();
  private readonly wisps: THREE.InstancedMesh | null = null;
  private readonly fade: THREE.InstancedBufferAttribute | null = null;
  private readonly crest: THREE.Vector3[] = [];
  private readonly up = new THREE.Vector3();
  private readonly down = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly m = new THREE.Matrix4();
  private readonly s = new THREE.Vector3();
  private readonly v = new THREE.Vector3();

  constructor(desert: DesertShapes | null, ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'desert-landmarks';
    if (!desert) return;
    const dirOf = (f: number, i: number, j: number): THREE.Vector3 => {
      const s = spherifyInt(cubePos(f, i, j));
      return new THREE.Vector3(s[0], s[1], s[2]).normalize();
    };
    if (desert.saltPans.length) this.salt(desert, dirOf, ground);
    const d = desert.singing;
    if (!d) return;
    const centre = dirOf(d.face, d.ci, d.cj);
    this.up.copy(centre);
    this.down.copy(dirOf(d.face, d.ci + d.di, d.cj + d.dj)).sub(centre).normalize();
    this.side.crossVectors(this.up, this.down).normalize();
    this.duneSkin(d, dirOf, ground);
    const S = GRID_N + 1;
    for (const k of d.crest) {
      const p = dirOf(d.face, k % S, Math.floor(k / S));
      this.crest.push(p.multiplyScalar(R + ground(p.x, p.y, p.z)));
    }
    const quad = new THREE.PlaneGeometry(1, 1);
    const fade = new THREE.InstancedBufferAttribute(new Float32Array(WISPS), 1);
    quad.setAttribute('iFade', fade);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const dd: N = length(uv().sub(vec2(0.5)));
    const soft: N = smoothstep(0.5, 0.05, dd);
    const grain: N = fract(sin(uv().x.mul(91.7).add(uv().y.mul(47.3))).mul(43758.5)).mul(0.35).add(0.65);
    mat.colorNode = vec3(0.86, 0.66, 0.46);
    mat.opacityNode = soft.mul(grain).mul(attribute('iFade', 'float'));
    mat.name = 'dune-sand';
    const mesh = new THREE.InstancedMesh(quad, mat, WISPS);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    mesh.name = 'dune-sand';
    this.wisps = mesh;
    this.fade = fade;
    this.group.add(mesh);
  }

  /**
   * Step 89: a skin of dune sand over the Singing Dune where it is steep (the ground look turns any slope that steep to
   * rock), fading out on the gentle slopes into the ground's own sand and ragged at its edge.
   */
  private duneSkin(d: NonNullable<DesertShapes['singing']>, dirOf: (f: number, i: number, j: number) => THREE.Vector3, ground: (x: number, y: number, z: number) => number): void {
    const S = GRID_N + 1;
    const crest = d.crest.map((k) => [k % S, Math.floor(k / S)]);
    const reach = Math.max(SINGING_DUNE.windCells, SINGING_DUNE.leeCells) + 2.5;
    const o = dirOf(d.face, d.ci, d.cj);
    const ei = dirOf(d.face, d.ci + 1, d.cj).sub(o), ej = dirOf(d.face, d.ci, d.cj + 1).sub(o);
    const span = SINGING_DUNE.halfCells + SINGING_DUNE.hornCells + reach + 1;
    const STEP = 0.34;
    const n = Math.round((2 * span) / STEP);
    const pos: number[] = [], uvs: number[] = [], edge: number[] = [], idx: number[] = [];
    const q = new THREE.Vector3();
    for (let b = 0; b <= n; b++)
      for (let a = 0; a <= n; a++) {
        const x = -span + a * STEP, y = -span + b * STEP;
        let dm = Infinity;
        for (const [ci, cj] of crest) dm = Math.min(dm, (ci - d.ci - x) ** 2 + (cj - d.cj - y) ** 2);
        dm = Math.sqrt(dm);
        q.copy(o).addScaledVector(ei, x).addScaledVector(ej, y).normalize();
        const g = ground(q.x, q.y, q.z);
        const m = q.clone();
        q.multiplyScalar(R + g + 0.06);
        pos.push(q.x, q.y, q.z);
        uvs.push((x * CELL_M) / 5, (y * CELL_M) / 5);
        const rag = 0.6 * valueNoise(m.x * 40, m.y * 40 + m.z * 40, 1.3);
        edge.push(Math.max(0, Math.min(1, (dm - reach + 2 + rag) / 2)));
      }
    for (let b = 0; b < n; b++)
      for (let a = 0; a < n; a++) {
        const i0 = b * (n + 1) + a;
        idx.push(i0, i0 + n + 1, i0 + 1, i0 + 1, i0 + n + 1, i0 + n + 2);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    // How steep each vertex is (cos of its slope): the skin shows where the ground would draw rock.
    const pa = g.getAttribute('position'), na = g.getAttribute('normal');
    const steep = new Float32Array(pa.count);
    const v = new THREE.Vector3(), nn = new THREE.Vector3();
    for (let i = 0; i < pa.count; i++) {
      v.set(pa.getX(i), pa.getY(i), pa.getZ(i)).normalize();
      nn.set(na.getX(i), na.getY(i), na.getZ(i));
      steep[i] = nn.dot(v);
    }
    g.setAttribute('cosUp', new THREE.BufferAttribute(steep, 1));
    g.setAttribute('edge', new THREE.Float32BufferAttribute(edge, 1));
    g.computeBoundingSphere();
    const map = new KeptTextureLoader().load(`${import.meta.env.BASE_URL}textures/landmarks/dunesand.jpg`);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const m = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    m.colorNode = texture(map, uv()).rgb;
    const show: N = float(1).sub(smoothstep(0.88, 0.95, attribute('cosUp', 'float')));
    m.opacityNode = show.mul(float(1).sub(smoothstep(0.0, 1.0, attribute('edge', 'float'))));
    m.name = 'dune-skin';
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    mesh.name = 'dune-skin';
    this.group.add(mesh);
  }

  private salt(desert: DesertShapes, dirOf: (f: number, i: number, j: number) => THREE.Vector3, ground: (x: number, y: number, z: number) => number): void {
    const map = new KeptTextureLoader().load(`${import.meta.env.BASE_URL}textures/landmarks/salt.jpg`);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const cm = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.55, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const e: N = attribute('edge', 'float');
    const c: N = texture(map, uv()).rgb;
    // Brighter in the middle, a dusting of the red sand blown over it toward the rim.
    cm.colorNode = mix(c.mul(1.02), c.mul(vec3(0.95, 0.8, 0.68)), smoothstep(0.2, 0.9, e));
    cm.opacityNode = float(1).sub(smoothstep(0.55, 1.0, e));
    cm.name = 'salt-pan';
    const crystal = new THREE.OctahedronGeometry(1, 0);
    crystal.scale(0.75, 1.15, 0.75);
    crystal.translate(0, 0.45, 0);
    const xm = new THREE.MeshStandardMaterial({ color: 0xfbf9f5, roughness: 0.35, metalness: 0, emissive: 0x6a6660 });
    xm.name = 'salt-crystal';
    const xs = new THREE.InstancedMesh(crystal, xm, desert.saltPans.length * CRYSTALS);
    xs.name = 'salt-crystals';
    xs.castShadow = true;
    xs.receiveShadow = true;
    const q = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), quat = new THREE.Quaternion(), spin = new THREE.Quaternion(), sc = new THREE.Vector3();
    let n = 0;
    desert.saltPans.forEach((pan, pk) => {
      const centre = dirOf(pan.face, pan.ci, pan.cj);
      const e1 = new THREE.Vector3(0, 0, 1).cross(centre);
      if (e1.lengthSq() < 1e-6) e1.set(1, 0, 0).cross(centre);
      e1.normalize();
      const e2 = new THREE.Vector3().crossVectors(centre, e1);
      const outerM = (pan.rCells + 1.6) * CELL_M;
      const RINGS = 20, SEGS = 64;
      const pos: number[] = [], uvs: number[] = [], edge: number[] = [], idx: number[] = [];
      for (let r = 0; r <= RINGS; r++)
        for (let a = 0; a < SEGS; a++) {
          const rr = (r / RINGS) * outerM, ang = (a / SEGS) * Math.PI * 2;
          const x = Math.cos(ang) * rr, y = Math.sin(ang) * rr;
          q.copy(centre).multiplyScalar(R).addScaledVector(e1, x).addScaledVector(e2, y).normalize();
          const g = ground(q.x, q.y, q.z);
          q.multiplyScalar(R + g + 0.05);
          pos.push(q.x, q.y, q.z);
          uvs.push(x / 6, y / 6);
          const rag = 0.14 * valueNoise(Math.cos(ang) * 3 + pk * 7, Math.sin(ang) * 3, 1.5);
          edge.push(Math.max(0, Math.min(1, (rr / outerM - 0.5 + rag) / 0.5)));
          if (r < RINGS) {
            const n0 = r * SEGS + a, n1 = r * SEGS + ((a + 1) % SEGS);
            idx.push(n0, n0 + SEGS, n1, n1, n0 + SEGS, n1 + SEGS);
          }
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setAttribute('edge', new THREE.Float32BufferAttribute(edge, 1));
      g.setIndex(idx);
      g.computeVertexNormals();
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, cm);
      mesh.receiveShadow = true;
      mesh.renderOrder = 1;
      mesh.name = 'salt-pan';
      this.group.add(mesh);
      // Crystal clusters: in little groups, most toward the rim where the brine dried last.
      for (let c = 0; c < CRYSTALS; c++, n++) {
        const h1 = hash(pk * 97 + c * 1.31), h2 = hash(pk * 53 + c * 2.77), h3 = hash(pk * 11 + c * 5.03);
        const group = Math.floor(c / 5);
        const ga = hash(pk * 7 + group * 3.1) * Math.PI * 2, gr = (0.35 + 0.6 * Math.sqrt(hash(pk * 5 + group * 7.7))) * pan.rCells * CELL_M;
        const x = Math.cos(ga) * gr + (h1 - 0.5) * 0.7, y = Math.sin(ga) * gr + (h2 - 0.5) * 0.7;
        q.copy(centre).multiplyScalar(R).addScaledVector(e1, x).addScaledVector(e2, y).normalize();
        const up = q.clone();
        q.multiplyScalar(R + ground(q.x, q.y, q.z) - 0.03);
        quat.setFromUnitVectors(Y, up);
        // Leaning a little every which way.
        spin.setFromEuler(new THREE.Euler((h3 - 0.5) * 0.7, h1 * 6.28, (h2 - 0.5) * 0.7));
        quat.multiply(spin);
        const size = 0.12 + 0.3 * h3 * h3;
        sc.set(size, size * (0.8 + h1), size);
        this.m.compose(q, quat, sc);
        xs.setMatrixAt(n, this.m);
      }
    });
    xs.instanceMatrix.needsUpdate = true;
    xs.computeBoundingSphere();
    this.group.add(xs);
  }

  /** Each frame: sand veils streaming off the crest, billboarded to the camera. */
  update(now: number, camera: THREE.Camera): void {
    const mesh = this.wisps, fade = this.fade;
    if (!mesh || !fade || !this.crest.length) return;
    const F = fade.array as Float32Array;
    for (let i = 0; i < WISPS; i++) {
      const h1 = hash(i * 7.31), h2 = hash(i * 3.17), h3 = hash(i * 5.91);
      const a = (now * (0.8 + 0.4 * h3) + h1 * WISP_LIFE) % WISP_LIFE;
      const from = this.crest[Math.floor(h2 * this.crest.length) % this.crest.length];
      // Lifted off the crest, carried downwind over the slip face and sinking as it thins.
      this.v.copy(from).addScaledVector(this.down, 0.5 + a * 2.6).addScaledVector(this.side, (h3 - 0.5) * 2.5 + a * 0.3).addScaledVector(this.up, 0.3 + a * 0.45 - a * a * 0.06);
      const size = 0.5 + a * 0.45;
      F[i] = Math.min(1, a * 2.5) * (1 - a / WISP_LIFE) * 0.16;
      this.s.set(size, size, size);
      this.m.compose(this.v, camera.quaternion, this.s);
      mesh.setMatrixAt(i, this.m);
    }
    mesh.instanceMatrix.needsUpdate = true;
    fade.needsUpdate = true;
  }
}

function hash(x: number): number {
  const s = Math.sin(x * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

