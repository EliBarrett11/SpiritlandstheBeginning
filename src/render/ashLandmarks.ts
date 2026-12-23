import * as THREE from 'three/webgpu';
import { abs, attribute, float, length, max, mix, mx_noise_float, positionWorld, pow, smoothstep, uv, vec2, vec3 } from 'three/tsl';
import { R } from './terrainMath';
import { seaTime } from './sea';
import { Parts } from './jungleLandmarks';
import { cubePos, spherifyInt } from '../sim/cube';
import { KIND_OBSIDIAN, KIND_TUBE, type BoulderList } from '../sim/boulders';
import type { AshShapes } from '../sim/ash';
import { GRID_N } from '../sim/planetConstants';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;

const CELL_M = ((Math.PI / 2) * R) / GRID_N;
/** Steam jets: puffs per jet, the time between blasts and how long one lasts (s), and how near the camera (m). */
const JET_PUFFS = 40;
const JET_PERIOD = [16, 24] as const;
const JET_BLAST = 5;
const JET_LIFE = 3.2;
const JET_NEAR_M = 260;
/** Smoke over the caldera: puffs and how long one lives (s). */
const SMOKE = 28;
const SMOKE_LIFE = 14;

/**
 * Step 93: the Ashlands' landmarks drawn (render only; the rules place them: src/sim/ash.ts raiseCaldera and
 * placeVents' jets, src/sim/boulders.ts KIND_OBSIDIAN / KIND_TUBE).
 *  - The Ember Caldera's lava: a churning lake of dark crust plates with blazing orange-yellow seams between them,
 *    slowly drifting, glowing brightest where the crust is thinnest; a slow plume of smoke rising out of the crater.
 *  - Steam jets: some hot vents now and then roar out a tall white column of steam for a few seconds.
 *  - Obsidian spires: clusters of tall, sharp, faceted shards of black volcanic glass with a glassy sheen.
 *  - Lava tubes: long, low, broken arches of dark ropey basalt, half sunk in the ash, their roofs fallen in midway.
 */
export class AshLandmarksView {
  readonly group = new THREE.Group();
  /** Tools: hold every steam jet mid-blast (for screenshots). */
  hold = false;
  private readonly jets: { p: THREE.Vector3; up: THREE.Vector3; period: number; phase: number; seed: number }[] = [];
  private jetMesh: THREE.InstancedMesh | null = null;
  private jetFade: THREE.InstancedBufferAttribute | null = null;
  private smoke: { p: THREE.Vector3; up: THREE.Vector3; r: number } | null = null;
  private smokeMesh: THREE.InstancedMesh | null = null;
  private smokeFade: THREE.InstancedBufferAttribute | null = null;
  private readonly m = new THREE.Matrix4();
  private readonly s = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly t1 = new THREE.Vector3();
  private readonly t2 = new THREE.Vector3();

  constructor(list: BoulderList, ash: AshShapes | null, ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'ash-landmarks';
    if (!ash) return;
    const dirOf = (f: number, i: number, j: number): THREE.Vector3 => {
      const s = spherifyInt(cubePos(f, i, j));
      return new THREE.Vector3(s[0], s[1], s[2]).normalize();
    };
    const at = (d: THREE.Vector3, lift: number): THREE.Vector3 => d.clone().normalize().multiplyScalar(R + ground(d.x, d.y, d.z) + lift);
    const frame = (up: THREE.Vector3): [THREE.Vector3, THREE.Vector3] => {
      const e1 = new THREE.Vector3(0, 0, 1).cross(up);
      if (e1.lengthSq() < 1e-6) e1.set(1, 0, 0).cross(up);
      e1.normalize();
      return [e1, new THREE.Vector3().crossVectors(up, e1)];
    };
    const rnd = mulberry(0x0b51);

    // ---- the Ember Caldera's lava lake
    const cal = ash.caldera;
    if (cal) {
      const centre = dirOf(cal.face, cal.ci, cal.cj);
      const [e1, e2] = frame(centre);
      const reach = (cal.craterCells + 0.3) * CELL_M;
      const level = R + cal.lavaCm / 100;
      // A round sheet at the lava's level; the crater walls hide its edge.
      const RINGS = 16, SEGS = 48;
      const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
      const q = new THREE.Vector3();
      for (let r = 0; r <= RINGS; r++)
        for (let s = 0; s <= SEGS; s++) {
          const a = (s / SEGS) * Math.PI * 2, d = (r / RINGS) * reach;
          q.copy(centre).addScaledVector(e1, (Math.cos(a) * d) / R).addScaledVector(e2, (Math.sin(a) * d) / R).normalize().multiplyScalar(level);
          pos.push(q.x, q.y, q.z);
          uvs.push(r / RINGS, s / SEGS);
        }
      for (let r = 0; r < RINGS; r++)
        for (let s = 0; s < SEGS; s++) {
          const i0 = r * (SEGS + 1) + s;
          idx.push(i0, i0 + SEGS + 1, i0 + 1, i0 + 1, i0 + SEGS + 1, i0 + SEGS + 2);
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      g.computeBoundingSphere();
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.75, metalness: 0 });
      // Crust plates: cells of a slowly drifting noise; seams glow between them, the plates' edges warm.
      const p: N = positionWorld.mul(0.32);
      const drift: N = vec3(seaTime.mul(0.05), seaTime.mul(-0.03), seaTime.mul(0.04));
      const n1: N = mx_noise_float(p.add(drift));
      const n2: N = mx_noise_float(p.mul(2.7).sub(drift.mul(1.6)));
      const plate: N = abs(n1.add(n2.mul(0.35)));
      const seam: N = smoothstep(0.075, 0.0, plate);
      const warm: N = smoothstep(0.2, 0.03, plate);
      // A slow breathing glow: the whole lake brightens and dims.
      const breathe: N = mx_noise_float(vec3(seaTime.mul(0.15), 3.1, 7.7)).mul(0.25).add(1);
      const crustC: N = vec3(0.014, 0.012, 0.011).mul(mx_noise_float(positionWorld.mul(3.1)).mul(0.3).add(0.85));
      m.colorNode = mix(crustC, vec3(0.35, 0.08, 0.02), warm.mul(0.7));
      // Dull red where the crust thins, orange in the seams, yellow-white only at their hottest middle.
      const hot: N = mix(vec3(2.2, 0.42, 0.05), vec3(3.6, 1.6, 0.35), pow(seam, float(4)));
      m.emissiveNode = hot.mul(max(seam, warm.mul(0.12))).mul(breathe);
      m.roughnessNode = mix(float(1), float(0.6), warm);
      m.name = 'ember-lava';
      const lava = new THREE.Mesh(g, m);
      lava.name = 'ember-lava';
      lava.receiveShadow = false;
      this.group.add(lava);
      this.smoke = { p: centre.clone().multiplyScalar(level + 0.5), up: centre.clone(), r: reach * 0.7 };
      // Smoke: big soft dark puffs rising slowly out of the crater and drifting off.
      const quad = new THREE.PlaneGeometry(1, 1);
      const fade = new THREE.InstancedBufferAttribute(new Float32Array(SMOKE), 1);
      quad.setAttribute('iFade', fade);
      const sm = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 1, metalness: 0 });
      const dd: N = length(uv().sub(vec2(0.5)));
      const soft: N = smoothstep(0.5, 0.05, dd);
      sm.colorNode = vec3(0.32, 0.3, 0.29);
      sm.opacityNode = soft.mul(soft).mul(attribute('iFade', 'float'));
      // (A faint warm underglow from the lava on the low smoke.)
      sm.emissiveNode = vec3(0.35, 0.09, 0.02).mul(attribute('iFade', 'float')).mul(soft);
      sm.name = 'ember-smoke';
      const sMesh = new THREE.InstancedMesh(quad, sm, SMOKE);
      sMesh.frustumCulled = false;
      sMesh.renderOrder = 4;
      sMesh.name = 'ember-smoke';
      this.smokeMesh = sMesh;
      this.smokeFade = fade;
      this.group.add(sMesh);
    }

    // ---- obsidian spires
    const shards = new Parts();
    const tubes = new Parts();
    for (let k = 0; k < list.count; k++) {
      const kind = list.kind[k];
      if (kind !== KIND_OBSIDIAN && kind !== KIND_TUBE) continue;
      const up = new THREE.Vector3(list.pos[k * 3], list.pos[k * 3 + 1], list.pos[k * 3 + 2]).normalize();
      const [e1, e2] = frame(up);
      const yaw = (list.yaw[k] / 256) * Math.PI * 2;
      const fwd = e1.clone().multiplyScalar(Math.cos(yaw)).addScaledVector(e2, Math.sin(yaw));
      const side = new THREE.Vector3().crossVectors(up, fwd);
      if (kind === KIND_OBSIDIAN) {
        const base = at(up, -0.3);
        const rad = list.diamCm[k] / 200, tall = list.liftCm[k] / 100;
        // A faceted shard: five sides, swelling a little then narrowing to a sharp, slightly bent tip; leaning out.
        const lean = fwd.clone().multiplyScalar(0.08 + rnd() * 0.18).addScaledVector(side, (rnd() - 0.5) * 0.2);
        const pts: THREE.Vector3[] = [], rs: number[] = [];
        const S = 6;
        for (let a = 0; a <= S; a++) {
          const t = a / S;
          pts.push(base.clone().addScaledVector(up, t * (tall + 0.3)).addScaledVector(lean, t * t * tall));
          rs.push(rad * (a === S ? 0.02 : (1 - Math.pow(t, 1.6)) * (1 + 0.15 * Math.sin(t * 3.1))));
        }
        // (Uneven faces: a strong ripple round the section, so each shard is a broken, many-faceted blade.)
        shards.tube(pts, rs, up, 6, 0.5, 0.32);
        // A few small splinters lying round its foot.
        for (let c = 0; c < 3; c++) {
          const a = rnd() * Math.PI * 2, d = rad * (1.6 + rnd() * 1.4);
          const out = e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a));
          const p0 = base.clone().addScaledVector(out, d).addScaledVector(up, 0.25);
          const p1 = p0.clone().addScaledVector(out, 0.3 + rnd() * 0.5).addScaledVector(up, 0.35 + rnd() * 0.5);
          shards.tube([p0, p1], [rad * 0.35, 0.01], up, 4, 0.5, 0.2);
        }
      } else {
        // A lava tube: a half-round arch of rock along its length, the roof fallen in across its middle.
        const base = at(up, 0);
        const half = list.diamCm[k] / 200, len = list.liftCm[k] / 100;
        const gapA = 0.38 + rnd() * 0.1, gapB = gapA + 0.14 + rnd() * 0.08;
        for (const [a0, a1] of [[0, gapA], [gapB, 1]] as const) {
          const n = Math.max(3, Math.round((a1 - a0) * 10));
          const SIDES = 12;
          const first = tubes.pos.length / 3;
          // Outer and inner shells of the arch (sunk 40% of its radius), joined round the cut ends.
          for (const shell of [1, 0.7]) {
            for (let a = 0; a <= n; a++) {
              const t = a0 + ((a1 - a0) * a) / n;
              const c = base.clone().addScaledVector(fwd, (t - 0.5) * len).addScaledVector(up, -half * 0.4);
              const sag = 1 - 0.12 * Math.sin(t * Math.PI * 3.3 + k);
              for (let s = 0; s <= SIDES; s++) {
                const ang = (s / SIDES) * Math.PI;
                const bump = 1 + 0.08 * Math.sin(ang * 5 + t * 17 + k) + 0.05 * Math.sin(ang * 11 - t * 31);
                const r = half * shell * bump * sag;
                const nrm = side.clone().multiplyScalar(Math.cos(ang)).addScaledVector(up, Math.sin(ang));
                const q = c.clone().addScaledVector(nrm, r);
                tubes.pos.push(q.x, q.y, q.z);
                const nn = shell === 1 ? nrm : nrm.clone().negate();
                tubes.nor.push(nn.x, nn.y, nn.z);
                tubes.uv.push((s / SIDES) * half * 2, t * len * 0.5);
                tubes.moss.push(shell === 1 ? Math.max(0, nrm.dot(up)) : 0);
              }
            }
          }
          const W = SIDES + 1, ringStride = W, shellStride = (n + 1) * W;
          for (let sh = 0; sh < 2; sh++)
            for (let a = 0; a < n; a++)
              for (let s = 0; s < SIDES; s++) {
                const i0 = first + sh * shellStride + a * ringStride + s;
                if (sh === 0) tubes.idx.push(i0, i0 + W, i0 + 1, i0 + 1, i0 + W, i0 + W + 1);
                else tubes.idx.push(i0, i0 + 1, i0 + W, i0 + 1, i0 + W + 1, i0 + W);
              }
          // The broken ends: a band joining outer to inner.
          for (const a of [0, n])
            for (let s = 0; s < SIDES; s++) {
              const o = first + a * W + s, i = first + shellStride + a * W + s;
              tubes.idx.push(o, i, o + 1, o + 1, i, i + 1, o, o + 1, i, o + 1, i + 1, i);
            }
        }
      }
    }
    if (shards.pos.length) {
      // Black volcanic glass: near-black, glossy, a faint blue-violet sheen on the facets catching the light.
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.12, metalness: 0, flatShading: true });
      const streak: N = mx_noise_float(positionWorld.mul(vec3(1.2, 6, 1.2))).mul(0.5).add(0.5);
      m.colorNode = mix(vec3(0.006, 0.006, 0.008), vec3(0.03, 0.027, 0.04), streak.mul(0.6));
      m.roughnessNode = mix(float(0.08), float(0.3), streak);
      m.name = 'obsidian';
      const mesh = new THREE.Mesh(shards.geometry(), m);
      mesh.name = 'obsidian-spires';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    if (tubes.pos.length) {
      // Dark basalt: ropey bands along the flow, grey ash dust settled on top.
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.88, metalness: 0, side: THREE.DoubleSide });
      const rope: N = mx_noise_float(positionWorld.mul(vec3(2.2, 2.2, 2.2))).mul(0.5).add(0.5);
      const fine: N = mx_noise_float(positionWorld.mul(9)).mul(0.5).add(0.5);
      const rock: N = vec3(0.055, 0.05, 0.048).mul(rope.mul(0.6).add(fine.mul(0.4)).mul(0.8).add(0.6));
      const dust: N = smoothstep(0.45, 0.85, attribute('moss', 'float').add(fine.mul(0.25)));
      m.colorNode = mix(rock, vec3(0.3, 0.29, 0.28).mul(fine.mul(0.3).add(0.8)), dust.mul(0.8));
      m.name = 'lava-tube';
      const mesh = new THREE.Mesh(tubes.geometry(), m);
      mesh.name = 'lava-tubes';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }

    // ---- steam jets (on some of the hot vents)
    for (const n of ash.jets) {
      const vt = ash.vents[n];
      if (!vt) continue;
      const up = dirOf(vt.face, vt.i, vt.j);
      const seed = vt.face * 997 + vt.i * 31 + vt.j;
      const period = JET_PERIOD[0] + hash(seed * 0.37) * (JET_PERIOD[1] - JET_PERIOD[0]);
      this.jets.push({ p: at(up, 0), up, period, phase: hash(seed * 1.91) * period, seed });
    }
    if (this.jets.length) {
      const n = this.jets.length * JET_PUFFS;
      const quad = new THREE.PlaneGeometry(1, 1);
      const fade = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
      quad.setAttribute('iFade', fade);
      const pm = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 1, metalness: 0 });
      const dd: N = length(uv().sub(vec2(0.5)));
      const soft: N = smoothstep(0.5, 0.04, dd);
      pm.colorNode = vec3(0.95, 0.95, 0.95);
      pm.opacityNode = soft.mul(attribute('iFade', 'float'));
      // (Dense steam scatters light through itself: a little of its own brightness, so it reads white against the sky.)
      pm.emissiveNode = vec3(0.22, 0.22, 0.23).mul(soft);
      pm.name = 'ash-jet';
      const mesh = new THREE.InstancedMesh(quad, pm, n);
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      mesh.name = 'ash-jets';
      this.jetMesh = mesh;
      this.jetFade = fade;
      this.group.add(mesh);
    }
  }

  /** Each frame: the steam jets near the camera and the caldera's smoke, billboarded to the camera. */
  update(now: number, camera: THREE.Camera): void {
    const mesh = this.jetMesh, fade = this.jetFade;
    if (mesh && fade) {
      const F = fade.array as Float32Array;
      let n = 0;
      for (const jt of this.jets) {
        const t = this.hold ? 4 : (now + jt.phase) % jt.period;
        const on = t < JET_BLAST + JET_LIFE && jt.p.distanceToSquared(camera.position) < JET_NEAR_M * JET_NEAR_M;
        this.side(jt.up);
        for (let i = 0; i < JET_PUFFS; i++, n++) {
          // Each puff leaves the vent at its own moment during the blast and lives JET_LIFE seconds.
          const born = (i / JET_PUFFS) * JET_BLAST;
          const a = t - born;
          if (!on || a < 0 || a > JET_LIFE) {
            F[n] = 0;
            this.m.makeScale(0, 0, 0);
            mesh.setMatrixAt(n, this.m);
            continue;
          }
          const h1 = hash(jt.seed + i * 7.7), h2 = hash(jt.seed * 1.3 + i * 3.3);
          // Shot straight up fast, slowing as it climbs (to ~12 m), spreading, and drifting downwind at the top.
          const rise = 13 * (1 - Math.exp(-a * 1.1));
          this.v.copy(jt.p).addScaledVector(jt.up, 0.3 + rise).addScaledVector(this.t1, (h1 - 0.5) * (0.4 + a * 0.9) + a * a * 0.35).addScaledVector(this.t2, (h2 - 0.5) * (0.4 + a * 0.9));
          const size = 1.6 + a * 2.4;
          F[n] = Math.min(1, a * 6) * (1 - a / JET_LIFE) * 0.75;
          this.s.set(size, size, size);
          this.m.compose(this.v, camera.quaternion, this.s);
          mesh.setMatrixAt(n, this.m);
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      fade.needsUpdate = true;
    }
    const sm = this.smokeMesh, sf = this.smokeFade, sk = this.smoke;
    if (sm && sf && sk) {
      const F = sf.array as Float32Array;
      this.side(sk.up);
      for (let i = 0; i < SMOKE; i++) {
        const h1 = hash(i * 7.7 + 1.3), h2 = hash(i * 3.3 + 9.1);
        const a = (now + h1 * SMOKE_LIFE) % SMOKE_LIFE;
        const ang = h2 * Math.PI * 2, d = Math.sqrt(h1) * sk.r;
        this.v.copy(sk.p)
          .addScaledVector(this.t1, Math.cos(ang) * d + a * a * 0.06)
          .addScaledVector(this.t2, Math.sin(ang) * d + a * 0.2)
          .addScaledVector(sk.up, a * 1.6);
        const size = 4 + a * 1.1;
        F[i] = Math.min(1, a * 0.8) * (1 - a / SMOKE_LIFE) * 0.42;
        this.s.set(size, size, size);
        this.m.compose(this.v, camera.quaternion, this.s);
        sm.setMatrixAt(i, this.m);
      }
      sm.instanceMatrix.needsUpdate = true;
      sf.needsUpdate = true;
    }
  }

  private side(up: THREE.Vector3): void {
    this.t1.set(0, 0, 1).cross(up);
    if (this.t1.lengthSq() < 1e-6) this.t1.set(1, 0, 0).cross(up);
    this.t1.normalize();
    this.t2.crossVectors(up, this.t1);
  }
}

function hash(x: number): number {
  const s = Math.sin(x * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
