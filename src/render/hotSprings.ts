import * as THREE from 'three/webgpu';
import { KeptTextureLoader } from './keptTexture';
import { attribute, float, fract, length, mix, positionWorld, smoothstep, texture, uv, vec2, vec3, sin } from 'three/tsl';
import { R, valueNoise } from './terrainMath';
import { seaTime } from './sea';
import { cubePos, spherifyInt } from '../sim/cube';
import { HOTSPRINGS, sinceGeyser, type HotSprings } from '../sim/hotsprings';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;

/** Steam puffs per pool, spray puffs per geyser. */
const STEAM = 26;
const SPRAY = 160;
const TICK_S = 0.1;
const STEAM_LIFE = 7;
const SPRAY_LIFE = 3.2;

/**
 * Step 72: the Steaming Springs drawn (render only; the rules shape the ground, place the pools and time the geysers,
 * src/sim/hotsprings.ts). A skin of orange and white mineral crust over the field (the T9 hot-spring rock, fading
 * into the land at its edge), milky turquoise pools, steam curling up off them all the time, and on each eruption a
 * column of white water and steam 12-16 m tall from the geyser's vent. Static meshes, plus one instanced set of soft
 * billboards placed each frame (steam and spray).
 */
export class HotSpringsView {
  readonly group = new THREE.Group();
  private readonly puffs: THREE.InstancedMesh | null = null;
  private readonly fade: THREE.InstancedBufferAttribute | null = null;
  private readonly tint: THREE.InstancedBufferAttribute | null = null;
  private readonly pools: { p: THREE.Vector3; up: THREE.Vector3; r: number }[] = [];
  private readonly vents: { p: THREE.Vector3; up: THREE.Vector3 }[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly s = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly t1 = new THREE.Vector3();
  private readonly t2 = new THREE.Vector3();
  /** Tools: hold every geyser this many seconds into an eruption (null: follow the rules' beat). */
  hold: number | null = null;

  constructor(private readonly hot: HotSprings | null, ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'hot-springs';
    if (!hot) return;
    const S = 105;
    const dirOf = (i: number, j: number): THREE.Vector3 => {
      const s = spherifyInt(cubePos(hot.face, i, j));
      return new THREE.Vector3(s[0], s[1], s[2]).normalize();
    };
    const centre = dirOf(hot.ci, hot.cj);
    const e1 = new THREE.Vector3(0, 0, 1).cross(centre);
    if (e1.lengthSq() < 1e-6) e1.set(1, 0, 0).cross(centre);
    e1.normalize();
    const e2 = new THREE.Vector3().crossVectors(centre, e1);
    void S;
    // The crust: a disc of rings following the ground, a few cm up, fading out ragged at the edge.
    const outerM = (hot.rCells + HOTSPRINGS.edgeCells) * 3.02;
    const RINGS = 28, SEGS = 72;
    const pos: number[] = [], uvs: number[] = [], edge: number[] = [], idx: number[] = [];
    const q = new THREE.Vector3();
    for (let r = 0; r <= RINGS; r++)
      for (let a = 0; a < SEGS; a++) {
        const rr = (r / RINGS) * outerM, ang = (a / SEGS) * Math.PI * 2;
        const x = Math.cos(ang) * rr, y = Math.sin(ang) * rr;
        q.copy(centre).multiplyScalar(R).addScaledVector(e1, x).addScaledVector(e2, y).normalize();
        const g = ground(q.x, q.y, q.z);
        q.multiplyScalar(R + g + 0.06);
        pos.push(q.x, q.y, q.z);
        uvs.push(x / 7, y / 7);
        // 0 inside the field, 1 at the rim (ragged with noise).
        const rag = 0.12 * valueNoise(Math.cos(ang) * 3 + 11, Math.sin(ang) * 3, 0.5);
        edge.push(Math.max(0, Math.min(1, (rr / outerM - 0.62 + rag) / 0.38)));
        if (r < RINGS) {
          const n0 = r * SEGS + a, n1 = r * SEGS + ((a + 1) % SEGS);
          idx.push(n0, n0 + SEGS, n1, n1, n0 + SEGS, n1 + SEGS);
        }
      }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    cg.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    cg.setAttribute('edge', new THREE.Float32BufferAttribute(edge, 1));
    cg.setIndex(idx);
    cg.computeVertexNormals();
    cg.computeBoundingSphere();
    const map = new KeptTextureLoader().load(`${import.meta.env.BASE_URL}textures/landmarks/hotspring.jpg`);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const cm = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.7, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const e: N = attribute('edge', 'float');
    cm.colorNode = texture(map, uv()).rgb.mul(0.92);
    cm.opacityNode = float(1).sub(smoothstep(0.0, 1.0, e));
    cm.name = 'hot-crust';
    const crust = new THREE.Mesh(cg, cm);
    crust.receiveShadow = true;
    crust.renderOrder = 1;
    crust.name = 'hot-crust';
    this.group.add(crust);
    // The pools: discs at their level, deep turquoise in the middle, milky blue to the crusted rim.
    const pp: number[] = [], pu: number[] = [], pi: number[] = [];
    for (const p of hot.pools) {
      const up = dirOf(p.i, p.j);
      const t1 = new THREE.Vector3(0, 0, 1).cross(up);
      if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0).cross(up);
      t1.normalize();
      const t2 = new THREE.Vector3().crossVectors(up, t1);
      const rM = (p.r + 0.45) * 3.02;
      const lvl = p.levelCm / 100;
      const base = pp.length / 3;
      pp.push(...up.clone().multiplyScalar(R + lvl).toArray());
      pu.push(0.5, 0.5);
      const SEG = 32;
      for (let a = 0; a < SEG; a++) {
        const ang = (a / SEG) * Math.PI * 2;
        const wob = 1 + 0.12 * valueNoise(Math.cos(ang) * 2 + p.i, Math.sin(ang) * 2 + p.j, 3.1);
        const w = up.clone().multiplyScalar(R + lvl).addScaledVector(t1, Math.cos(ang) * rM * wob).addScaledVector(t2, Math.sin(ang) * rM * wob);
        pp.push(w.x, w.y, w.z);
        pu.push(0.5 + Math.cos(ang) * 0.5, 0.5 + Math.sin(ang) * 0.5);
        pi.push(base, base + 1 + a, base + 1 + ((a + 1) % SEG));
      }
      this.pools.push({ p: up.clone().multiplyScalar(R + lvl), up, r: rM });
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3));
    pg.setAttribute('uv', new THREE.Float32BufferAttribute(pu, 2));
    pg.setIndex(pi);
    pg.computeVertexNormals();
    pg.computeBoundingSphere();
    const pm = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.08, metalness: 0 });
    const d: N = length(uv().sub(vec2(0.5))).mul(2);
    const shimmer: N = sin(positionWorld.x.mul(3.1).add(positionWorld.z.mul(2.3)).add(seaTime.mul(1.3))).mul(0.03);
    pm.colorNode = mix(vec3(0.05, 0.42, 0.5), vec3(0.62, 0.8, 0.78), smoothstep(0.25, 1.0, d.add(shimmer)));
    pm.opacityNode = mix(float(0.92), float(0.55), smoothstep(0.7, 1.0, d));
    pm.emissiveNode = vec3(0.0, 0.035, 0.04);
    pm.name = 'hot-pool';
    const pools = new THREE.Mesh(pg, pm);
    pools.renderOrder = 2;
    pools.name = 'hot-pools';
    this.group.add(pools);
    for (const g of hot.geysers) {
      const up = new THREE.Vector3(g.pos[0], g.pos[1], g.pos[2]).normalize();
      this.vents.push({ p: up.clone().multiplyScalar(R + ground(up.x, up.y, up.z) + 0.5), up });
    }
    // Steam and spray: soft round puffs, faded and tinted per puff.
    const n = this.pools.length * STEAM + this.vents.length * SPRAY;
    const quad = new THREE.PlaneGeometry(1, 1);
    const fade = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    const tint = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    quad.setAttribute('iFade', fade);
    quad.setAttribute('iTint', tint);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const dd: N = length(uv().sub(vec2(0.5)));
    const soft: N = smoothstep(0.5, 0.04, dd);
    // (A little noise in each puff: wisps, not discs.)
    const wisp: N = fract(sin(uv().x.mul(12.9).add(uv().y.mul(78.2))).mul(43758.5)).mul(0.25).add(0.75);
    mat.colorNode = mix(vec3(0.9, 0.92, 0.93), vec3(0.98, 0.99, 1.0), attribute('iTint', 'float'));
    mat.opacityNode = soft.mul(soft).mul(wisp).mul(attribute('iFade', 'float'));
    mat.name = 'hot-steam';
    const mesh = new THREE.InstancedMesh(quad, mat, n);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    mesh.name = 'hot-steam';
    this.puffs = mesh;
    this.fade = fade;
    this.tint = tint;
    this.group.add(mesh);
  }

  /** Each frame: the pools' steam (always) and each geyser's latest eruption, billboarded to the camera. */
  update(tick: number, alpha: number, now: number, camera: THREE.Camera): void {
    const mesh = this.puffs, fade = this.fade, tint = this.tint, hot = this.hot;
    if (!mesh || !fade || !tint || !hot) return;
    const F = fade.array as Float32Array, T = tint.array as Float32Array;
    let n = 0;
    for (let k = 0; k < this.pools.length; k++) {
      const pool = this.pools[k];
      this.side(pool.up);
      for (let i = 0; i < STEAM; i++, n++) {
        const h1 = hash(k * 31 + i * 7.7), h2 = hash(k * 13 + i * 3.3), h3 = hash(k * 7 + i * 5.1);
        const a = (now + h1 * STEAM_LIFE) % STEAM_LIFE;
        const ang = h2 * Math.PI * 2, rr = Math.sqrt(h3) * pool.r * 0.8;
        // Rising slowly, drifting with a light wind, swelling and thinning out.
        this.v.copy(pool.p).addScaledVector(this.t1, Math.cos(ang) * rr + a * 0.35).addScaledVector(this.t2, Math.sin(ang) * rr + a * 0.12).addScaledVector(pool.up, 0.2 + a * 0.75);
        const size = 1.2 + a * 0.75;
        F[n] = Math.min(1, a * 1.5) * (1 - a / STEAM_LIFE) * 0.32;
        T[n] = h1;
        this.place(mesh, n, size, camera);
      }
    }
    for (let k = 0; k < this.vents.length; k++) {
      const vent = this.vents[k], g = hot.geysers[k];
      this.side(vent.up);
      const t = this.hold ?? (sinceGeyser(g, tick) + alpha) * TICK_S;
      for (let i = 0; i < SPRAY; i++, n++) {
        const h1 = hash(k * 131 + i * 7.13), h2 = hash(k * 17 + i * 3.71), h3 = hash(k * 59 + i * 11.3);
        const t0 = (i / SPRAY) * HOTSPRINGS.blastTicks * TICK_S;
        const a = t - t0;
        if (a < 0 || a > SPRAY_LIFE) {
          F[n] = 0;
          this.m.makeScale(0, 0, 0);
          mesh.setMatrixAt(n, this.m);
          continue;
        }
        // A straight, fast column with a wider plume of steam round it, falling back as drizzle and drifting.
        const core = i % 3 !== 0;
        const vUp = core ? 30 + 10 * h1 : 12 + 8 * h1;
        const drag = 1 - Math.exp(-a * 1.9);
        const height = Math.max(0, (vUp / 1.9) * drag - 0.5 * 9.8 * 0.3 * a * a);
        const spread = (core ? 0.35 : 1.6) * a;
        this.v.copy(vent.p).addScaledVector(vent.up, height).addScaledVector(this.t1, (h2 - 0.5) * 2 * spread + a * 0.4).addScaledVector(this.t2, (h3 - 0.5) * 2 * spread);
        const size = (core ? 0.6 : 1.2) + (core ? 1.4 : 3.2) * Math.min(1, a / 1.2);
        F[n] = Math.min(1, a * 8) * Math.pow(1 - a / SPRAY_LIFE, 1.3) * (core ? 0.75 : 0.45);
        T[n] = core ? 1 : 0.3;
        this.place(mesh, n, size, camera);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    fade.needsUpdate = true;
    tint.needsUpdate = true;
  }

  private side(up: THREE.Vector3): void {
    this.t1.set(0, 0, 1).cross(up);
    if (this.t1.lengthSq() < 1e-6) this.t1.set(1, 0, 0).cross(up);
    this.t1.normalize();
    this.t2.crossVectors(up, this.t1);
  }

  private place(mesh: THREE.InstancedMesh, n: number, size: number, camera: THREE.Camera): void {
    this.s.set(size, size, size);
    this.m.compose(this.v, camera.quaternion, this.s);
    mesh.setMatrixAt(n, this.m);
  }
}

function hash(x: number): number {
  const s = Math.sin(x * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}
