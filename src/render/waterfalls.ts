import * as THREE from 'three/webgpu';
import { KeptTextureLoader } from './keptTexture';
import { attribute, float, length, mix, smoothstep, texture, uv, vec2, vec3 } from 'three/tsl';
import { R } from './terrainMath';
import { seaTime } from './sea';
import { cubePos, spherifyInt } from '../sim/cube';
import { GRID_N } from '../sim/planetConstants';
import { RIVERS, type River } from '../sim/rivers';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;

const S = GRID_N + 1;
/** Rows down a falling sheet, columns across it. */
const ROWS = 18;
const COLS = 7;
/** Mist puffs per waterfall. */
const PUFFS = 48;
/** Metres per grid cell (the planet's 200 m radius over 104 cells a face quarter). */
const CELL_M = (Math.PI * 200) / 2 / GRID_N;

interface Fall {
  /** Where the water lands, the river's direction there, across it, up, and the drop (m). */
  foot: THREE.Vector3;
  fwd: THREE.Vector3;
  side: THREE.Vector3;
  up: THREE.Vector3;
  drop: number;
  width: number;
}

/**
 * Step 68: waterfalls drawn (render only; the rules find them where a river leaves a cliff's lip, src/sim/rivers.ts).
 * Each is a curved sheet of falling water from the lip, leaning out a little and dropping onto its plunge pool: the
 * T9 falls texture scrolled downwards in two layers at different speeds, thin and torn at the edges, thicker in the
 * middle. A ring of churning foam lies on the pool, and soft spray drifts up and away from the foot (the spray that
 * hides people in the rules). One mesh for all the sheets, one for the foam, one instanced set of mist puffs.
 */
export class WaterfallView {
  readonly group = new THREE.Group();
  private readonly falls: Fall[] = [];
  private readonly mist: THREE.InstancedMesh | null = null;
  private readonly fade: THREE.InstancedBufferAttribute | null = null;
  private readonly m = new THREE.Matrix4();
  private readonly s = new THREE.Vector3();
  private readonly v = new THREE.Vector3();

  constructor(rivers: readonly River[], ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'waterfalls';
    const dirOf = (face: number, k: number): THREE.Vector3 => {
      const c = spherifyInt(cubePos(face, k % S, (k / S) | 0));
      return new THREE.Vector3(c[0], c[1], c[2]).normalize();
    };
    const pos: number[] = [], uvs: number[] = [], along: number[] = [], idx: number[] = [];
    const fpos: number[] = [], fuv: number[] = [], fidx: number[] = [];
    for (const r of rivers)
      for (const f of r.falls) {
        const lipD = dirOf(r.face, r.path[f.lip]);
        const nextD = dirOf(r.face, r.path[f.lip + 1]);
        const footD = dirOf(r.face, r.path[f.foot]);
        const top = f.top / 100, bottom = f.bottom / 100;
        // The lip's edge: where the river's top level ends along the line (RIVERS.lipT of the way to the next point).
        const edgeD = lipD.clone().lerp(nextD, RIVERS.lipT / 1024).normalize();
        const up = footD.clone();
        const fwd = footD.clone().sub(lipD);
        fwd.addScaledVector(up, -fwd.dot(up)).normalize();
        const side = new THREE.Vector3().crossVectors(up, fwd).normalize();
        const p0 = edgeD.clone().multiplyScalar(R + top);
        const p2 = footD.clone().multiplyScalar(R + bottom);
        // How far out the falling water lands: past the cliff face, at least a metre beyond its foot.
        const dist = p2.clone().sub(p0).addScaledVector(up, -p2.clone().sub(p0).dot(up)).length();
        const reach = Math.max(1.2, dist * 0.55);
        const p1 = p0.clone().addScaledVector(fwd, reach * 0.9);
        const land = p0.clone().addScaledVector(fwd, reach);
        land.normalize().multiplyScalar(R + bottom);
        const width = Math.max(3, (r.halfW + RIVERS.channelPad / 256) * 2 * CELL_M * 0.82);
        const base = pos.length / 3;
        const drop = top - bottom;
        // Rows from the lip down: a quadratic curve (out over the edge, then nearly straight down).
        for (let a = 0; a <= ROWS; a++) {
          const t = a / ROWS;
          const c = p0.clone().multiplyScalar((1 - t) * (1 - t)).addScaledVector(p1, 2 * t * (1 - t)).addScaledVector(land, t * t);
          // Never inside the rock: lifted off the ground below it (the cliff face) by a little.
          const cd = c.clone().normalize();
          const g = ground(cd.x, cd.y, cd.z);
          const rad = c.length();
          if (rad < R + g + 0.25 && t < 0.97) c.copy(cd.multiplyScalar(R + g + 0.25)).addScaledVector(fwd, 0.3);
          for (let b = 0; b <= COLS; b++) {
            const x = b / COLS - 0.5;
            // The sheet widens a little as it falls and bows out in the middle.
            const w = width * (1 + 0.18 * t);
            const q = c.clone().addScaledVector(side, x * w).addScaledVector(fwd, (0.25 - x * x) * 0.6 * t);
            pos.push(q.x, q.y, q.z);
            uvs.push((x + 0.5) * (w / 4), (t * drop) / 4);
            along.push(t);
          }
        }
        for (let a = 0; a < ROWS; a++)
          for (let b = 0; b < COLS; b++) {
            const i0 = base + a * (COLS + 1) + b, i1 = i0 + 1, i2 = i0 + COLS + 1, i3 = i2 + 1;
            idx.push(i0, i2, i1, i1, i2, i3);
          }
        // Foam: a disc on the pool where the water lands.
        const fb = fpos.length / 3;
        // (Centred a little back toward the cliff: the falling water churns the pool right under it.)
        const fr = width * 0.55 + drop * 0.08;
        const centre = land.clone().addScaledVector(fwd, -fr * 0.35).normalize().multiplyScalar(R + bottom + 0.04);
        fpos.push(centre.x, centre.y, centre.z);
        fuv.push(0, 0);
        const RING = 20;
        for (let k = 0; k <= RING; k++) {
          const ang = (k / RING) * Math.PI * 2;
          const q = centre.clone().addScaledVector(side, Math.cos(ang) * fr).addScaledVector(fwd, Math.sin(ang) * fr * 0.85);
          q.normalize().multiplyScalar(R + bottom + 0.04);
          fpos.push(q.x, q.y, q.z);
          fuv.push(1, k / RING);
          if (k > 0) fidx.push(fb, fb + k, fb + k + 1);
        }
        this.falls.push({ foot: centre, fwd, side, up, drop, width });
      }
    if (!this.falls.length) return;
    const map = new KeptTextureLoader().load(`${import.meta.env.BASE_URL}textures/landmarks/falls.jpg`);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 4;
    // ---- the sheets
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.35, metalness: 0 });
    const t: N = seaTime;
    const st: N = uv();
    const a1: N = texture(map, vec2(st.x, st.y.sub(t.mul(1.1)))).r;
    const a2: N = texture(map, vec2(st.x.mul(1.7).add(0.31), st.y.mul(1.3).sub(t.mul(1.9)))).r;
    const foam: N = a1.mul(0.6).add(a2.mul(0.55));
    const along2: N = attribute('along', 'float');
    // Thin and torn at the sides; whiter as it falls (air in it); a smooth darker glassy tongue at the lip.
    const edgeX: N = attribute('edgeX', 'float');
    const torn: N = smoothstep(0.0, 0.18, edgeX).mul(smoothstep(0.0, 0.18, float(1).sub(edgeX)));
    const white: N = smoothstep(0.05, 0.45, along2);
    mat.colorNode = mix(vec3(0.16, 0.24, 0.24), vec3(0.86, 0.9, 0.9), foam.mul(white.mul(0.75).add(0.25)).clamp(0, 1));
    mat.opacityNode = foam.mul(0.85).add(0.32).mul(torn.mul(0.85).add(foam.mul(0.15))).mul(smoothstep(0.0, 0.04, along2)).clamp(0, 0.95);
    const edgeArr: number[] = [];
    for (let n = 0; n < this.falls.length; n++)
      for (let a = 0; a <= ROWS; a++) for (let b = 0; b <= COLS; b++) edgeArr.push(b / COLS);
    geo.setAttribute('edgeX', new THREE.Float32BufferAttribute(edgeArr, 1));
    mat.name = 'waterfall';
    const sheet = new THREE.Mesh(geo, mat);
    sheet.name = 'waterfall-sheets';
    sheet.renderOrder = 6;
    this.group.add(sheet);
    // ---- the foam on the pools
    const fgeo = new THREE.BufferGeometry();
    fgeo.setAttribute('position', new THREE.Float32BufferAttribute(fpos, 3));
    fgeo.setAttribute('uv', new THREE.Float32BufferAttribute(fuv, 2));
    fgeo.setIndex(fidx);
    fgeo.computeVertexNormals();
    const fmat = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.6, metalness: 0 });
    const fu: N = uv();
    // Polar: out from the centre (u) and round it (v); the foam spreads outwards and thins.
    const f1: N = texture(map, vec2(fu.y.mul(6), fu.x.mul(1.5).sub(t.mul(0.35)))).r;
    const f2: N = texture(map, vec2(fu.y.mul(9).add(0.4), fu.x.mul(2.2).sub(t.mul(0.55)))).r;
    fmat.colorNode = vec3(0.88, 0.91, 0.9);
    // Thick churn in the middle, breaking up into streaks towards a soft rim.
    const fall0: N = float(1).sub(smoothstep(0.15, 0.95, fu.x));
    fmat.opacityNode = smoothstep(0.5, 0.95, f1.mul(0.55).add(f2.mul(0.45)).add(fall0.mul(0.2))).mul(fall0).mul(0.6);
    fmat.name = 'waterfall-foam';
    const foamMesh = new THREE.Mesh(fgeo, fmat);
    foamMesh.name = 'waterfall-foam';
    foamMesh.renderOrder = 6;
    this.group.add(foamMesh);
    // ---- mist: soft round puffs, faded per puff
    const n = this.falls.length * PUFFS;
    const quad = new THREE.PlaneGeometry(1, 1);
    const fade = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    quad.setAttribute('iFade', fade);
    const mm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const d: N = length(uv().sub(vec2(0.5)));
    const soft: N = smoothstep(0.5, 0.05, d);
    mm.colorNode = vec3(0.9, 0.93, 0.95);
    mm.opacityNode = soft.mul(soft).mul(attribute('iFade', 'float'));
    mm.name = 'waterfall-mist';
    const mesh = new THREE.InstancedMesh(quad, mm, n);
    mesh.frustumCulled = false;
    mesh.name = 'waterfall-mist';
    mesh.renderOrder = 7;
    this.mist = mesh;
    this.fade = fade;
    this.group.add(mesh);
  }

  /** Each frame: the mist puffs (billowing up from the foot and drifting away down the river), billboarded. */
  update(timeS: number, camera: THREE.Camera): void {
    const mesh = this.mist, fade = this.fade;
    if (!mesh || !fade) return;
    const F = fade.array as Float32Array;
    const LIFE = 5;
    for (let k = 0; k < this.falls.length; k++) {
      const f = this.falls[k];
      const big = Math.min(1.6, 0.6 + f.drop / 10);
      for (let i = 0; i < PUFFS; i++) {
        const n = k * PUFFS + i;
        const h1 = hash(k * 131 + i * 7.13), h2 = hash(k * 17 + i * 3.71), h3 = hash(k * 59 + i * 11.3);
        const a = (timeS / LIFE + h1) % 1;
        const age = a * LIFE;
        const rise = (0.6 + 2.2 * h2) * Math.sqrt(age) * big;
        const out = (0.8 + 2.2 * h3) * age * 0.6 * big;
        const sideways = (h2 - 0.5) * f.width * (0.6 + 0.3 * age);
        this.v.copy(f.foot).addScaledVector(f.up, 0.3 + rise).addScaledVector(f.fwd, out).addScaledVector(f.side, sideways);
        const size = (1.6 + 3.2 * Math.min(1, age / 2.5) + 1.2 * h3) * big;
        F[n] = Math.min(1, age * 2) * Math.pow(1 - a, 1.5) * (0.08 + 0.08 * h1);
        this.s.set(size, size, size);
        this.m.compose(this.v, camera.quaternion, this.s);
        mesh.setMatrixAt(n, this.m);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    fade.needsUpdate = true;
  }
}

function hash(x: number): number {
  const s = Math.sin(x * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}
