import * as THREE from 'three/webgpu';
import { KeptTextureLoader } from './keptTexture';
import { abs, atan, attribute, float, length, mix, sin, smoothstep, texture, uv, vec2, vec3 } from 'three/tsl';
import { R } from './terrainMath';
import { Parts } from './jungleLandmarks';
import { cubePos, spherifyInt } from '../sim/cube';
import { KIND_BOGOAK, type BoulderList } from '../sim/boulders';
import type { MireShapes } from '../sim/mire';
import { GRID_N } from '../sim/planetConstants';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;

const CELL_M = ((Math.PI / 2) * R) / GRID_N;
/** Bubbles per mud pot, wisps per ghost-light spot. */
const BUBBLES = 14;
const WISPS = 3;

/**
 * Step 91: the swamp's landmarks drawn (render only; the rules place them: src/sim/mire.ts placeMireLandmarks and
 * carveFenHollow, src/sim/boulders.ts KIND_BOGOAK).
 *  - Bog-oak stumps: ancient oak trunks blackened by centuries in the peat, snapped off ragged and hollow, a few roots
 *    clawing into the mud, moss on their upper sides.
 *  - The Lily Lagoon: giant round lily pads with upturned red rims, veined and notched, crowding the still water, with
 *    a few big white-and-pink flowers.
 *  - Bubbling mud pots: a glossy black patch of wet mud where fat bubbles swell, burst and ring outwards.
 *  - Ghost lights: pale green-blue glows drifting low over the pools and the Drowned Hollow, only at night.
 */
export class MireLandmarksView {
  readonly group = new THREE.Group();
  private readonly pots: { p: THREE.Vector3; up: THREE.Vector3; e1: THREE.Vector3; e2: THREE.Vector3 }[] = [];
  private readonly lights: { p: THREE.Vector3; up: THREE.Vector3; e1: THREE.Vector3; e2: THREE.Vector3 }[] = [];
  private bubbles: THREE.InstancedMesh | null = null;
  private rings: THREE.InstancedMesh | null = null;
  private ringFade: THREE.InstancedBufferAttribute | null = null;
  private wisps: THREE.InstancedMesh | null = null;
  private wispFade: THREE.InstancedBufferAttribute | null = null;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();

  constructor(list: BoulderList, mire: MireShapes | null, private readonly ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'mire-landmarks';
    if (!mire) return;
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
    const rnd = mulberry(0xb06a);

    // ---- bog-oak stumps
    const stumps = new Parts();
    for (let k = 0; k < list.count; k++) {
      if (list.kind[k] !== KIND_BOGOAK) continue;
      const up = new THREE.Vector3(list.pos[k * 3], list.pos[k * 3 + 1], list.pos[k * 3 + 2]).normalize();
      const base = at(up, 0);
      const rad = list.diamCm[k] / 200, tall = list.liftCm[k] / 100;
      const [e1, e2] = frame(up);
      const yaw = (list.yaw[k] / 256) * Math.PI * 2;
      const lean = e1.clone().multiplyScalar(Math.cos(yaw)).addScaledVector(e2, Math.sin(yaw)).multiplyScalar(0.12);
      const pts: THREE.Vector3[] = [], rs: number[] = [];
      const S = 7;
      for (let a = 0; a <= S; a++) {
        const t = a / S;
        pts.push(base.clone().addScaledVector(up, -0.4 + t * (tall + 0.4)).addScaledVector(lean, t * tall));
        // A flared foot narrowing to the trunk.
        rs.push(rad * (0.82 + 0.5 * Math.pow(1 - Math.min(1, t * 2.2), 2)));
      }
      const first = stumps.pos.length / 3;
      stumps.tube(pts, rs, up, 14, 1, 0.12);
      // The snapped top: the last ring jagged (splinters up, bites down), the trunk hollow inside.
      const W = 15, top = first + S * W;
      for (let s = 0; s < W; s++) {
        const o = (top + s) * 3;
        const jag = (rnd() - 0.55) * rad * 0.9 + (s % 4 === 0 ? rad * 0.5 : 0);
        stumps.pos[o] += up.x * jag;
        stumps.pos[o + 1] += up.y * jag;
        stumps.pos[o + 2] += up.z * jag;
      }
      // Inner wall (the rotten heart), a little inside the shell, down from the top.
      const inner: THREE.Vector3[] = [pts[S].clone().addScaledVector(up, -Math.min(tall * 0.6, 0.7)), pts[S].clone()];
      stumps.tube(inner, [rs[S] * 0.7, rs[S] * 0.8], up, 12, 1, 0.1);
      // Roots clawing into the mud.
      const nr = 3 + (k % 3);
      for (let r = 0; r < nr; r++) {
        const a = yaw + (r / nr) * Math.PI * 2 + rnd() * 0.5;
        const out = e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a));
        const l = rad * (1.3 + rnd() * 0.9);
        const p0 = base.clone().addScaledVector(up, 0.25).addScaledVector(out, rad * 0.6);
        const p1 = base.clone().addScaledVector(up, 0.12).addScaledVector(out, rad * 0.6 + l * 0.5);
        const p2 = base.clone().addScaledVector(up, -0.25).addScaledVector(out, rad * 0.6 + l);
        stumps.tube([p0, p1, p2], [rad * 0.32, rad * 0.2, rad * 0.07], up, 7, 0.6, 0.15);
      }
    }
    if (stumps.pos.length) {
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
      const map = loadTex('bogoak.jpg');
      const c: N = texture(map, uv()).rgb;
      const lum: N = c.dot(vec3(0.3, 0.55, 0.15));
      const patch: N = smoothstep(0.35, 0.6, texture(map, uv().mul(0.23).add(vec2(0.37, 0.11))).g.add(attribute('moss', 'float').mul(0.35)));
      const moss: N = vec3(0.05, 0.085, 0.02).mul(lum.mul(2.2).add(0.4));
      m.colorNode = mix(c, moss, smoothstep(0.35, 0.9, attribute('moss', 'float')).mul(patch).mul(0.75));
      m.name = 'bog-oak';
      const mesh = new THREE.Mesh(stumps.geometry(), m);
      mesh.name = 'bog-oak';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }

    // ---- the Lily Lagoon: giant pads and a few flowers
    const lg = mire.lagoon;
    if (lg) {
      const centre = dirOf(lg.face, lg.ci, lg.cj);
      const [e1, e2] = frame(centre);
      const reach = lg.rCells * CELL_M - 0.6;
      const pads: { x: number; y: number; r: number }[] = [];
      for (let t = 0; t < 1400 && pads.length < 160; t++) {
        const r = 0.7 + rnd() * rnd() * 1.3;
        const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * (reach - r * 0.5);
        const x = Math.cos(a) * d, y = Math.sin(a) * d;
        if (pads.some((p) => (p.x - x) ** 2 + (p.y - y) ** 2 < (p.r + r) * (p.r + r) * 0.86)) continue;
        pads.push({ x, y, r });
      }
      const geo = padGeometry();
      const pm = new THREE.MeshStandardNodeMaterial({ roughness: 0.42, metalness: 0, side: THREE.DoubleSide });
      const st: N = uv().sub(vec2(0.5)).mul(2);
      const rr: N = length(st);
      const ang: N = atan(st.y, st.x);
      // Veins running out from the middle, rings of cross-veins, a paler middle, a dark wet band, the red rim.
      const veins: N = smoothstep(0.9, 1.0, abs(sin(ang.mul(13)))).mul(smoothstep(0.08, 0.3, rr));
      const cross: N = smoothstep(0.93, 1.0, abs(sin(rr.mul(34)))).mul(0.5);
      const green: N = mix(vec3(0.035, 0.085, 0.016), vec3(0.075, 0.15, 0.03), smoothstep(0.9, 0.2, rr).mul(0.6).add(attribute('padTint', 'float').mul(0.4)));
      const lit: N = green.add(vec3(0.03, 0.05, 0.01).mul(veins.add(cross)));
      pm.colorNode = mix(lit, vec3(0.22, 0.045, 0.04), smoothstep(0.35, 0.8, attribute('rim', 'float')));
      pm.name = 'lily-pad';
      const tintA = new Float32Array(pads.length);
      const mesh = new THREE.InstancedMesh(geo, pm, pads.length);
      const base = new THREE.Matrix4(), rot = new THREE.Matrix4();
      for (let n = 0; n < pads.length; n++) {
        const p = pads[n];
        const d = centre.clone().multiplyScalar(R).addScaledVector(e1, p.x).addScaledVector(e2, p.y);
        const up = d.clone().normalize();
        const pos = up.clone().multiplyScalar(R + 0.035 + rnd() * 0.01);
        const [a1, a2] = frame(up);
        base.makeBasis(a1, up, a2.negate());
        rot.makeRotationY(rnd() * Math.PI * 2);
        this.m.copy(base).multiply(rot).scale(this.s.set(p.r, p.r, p.r)).setPosition(pos);
        mesh.setMatrixAt(n, this.m);
        tintA[n] = rnd();
      }
      geo.setAttribute('padTint', new THREE.InstancedBufferAttribute(tintA, 1));
      mesh.name = 'lily-pads';
      mesh.receiveShadow = true;
      this.group.add(mesh);
      // Flowers: a cup of pointed white petals blushing pink, on the water between the pads.
      const fl = new THREE.LatheGeometry([0, 0.06, 0.14, 0.2, 0.24].map((x, i) => new THREE.Vector2(x * 1.4, i * 0.06)), 12);
      const fm = new THREE.MeshStandardNodeMaterial({ roughness: 0.6, metalness: 0, side: THREE.DoubleSide });
      fm.colorNode = mix(vec3(0.85, 0.82, 0.76), vec3(0.75, 0.33, 0.45), smoothstep(0.3, 1.0, uv().y));
      fm.name = 'lily-flower';
      const nf = Math.min(12, pads.length);
      const flowers = new THREE.InstancedMesh(fl, fm, nf);
      for (let n = 0; n < nf; n++) {
        const p = pads[(n * 7) % pads.length];
        const d = centre.clone().multiplyScalar(R).addScaledVector(e1, p.x + p.r * 0.95).addScaledVector(e2, p.y);
        const up = d.clone().normalize();
        const [a1, a2] = frame(up);
        this.m.makeBasis(a1, up, a2.negate()).setPosition(up.multiplyScalar(R + 0.02));
        flowers.setMatrixAt(n, this.m);
      }
      flowers.name = 'lily-flowers';
      this.group.add(flowers);
    }

    // ---- bubbling mud pots
    if (mire.pots.length) {
      const disc = new THREE.CircleGeometry(1, 28);
      const dm = new THREE.MeshStandardNodeMaterial({ roughness: 0.12, metalness: 0, transparent: true, depthWrite: false });
      const dr: N = length(uv().sub(vec2(0.5))).mul(2);
      // Glossy black mud in the middle, a grey-brown crust of dried slurry round its edge.
      dm.colorNode = mix(vec3(0.02, 0.015, 0.01), vec3(0.11, 0.095, 0.075), smoothstep(0.55, 0.85, dr));
      dm.roughnessNode = mix(float(0.1), float(0.8), smoothstep(0.5, 0.8, dr));
      dm.opacityNode = smoothstep(1.0, 0.8, dr).mul(0.95);
      dm.name = 'mud-pot';
      for (const pt of mire.pots) {
        const up = dirOf(pt.face, pt.i, pt.j);
        const p = at(up, 0.035);
        const [e1, e2] = frame(up);
        // Draped over the ground (a pot can sit on a slope), a few cm above it.
        const g = disc.clone();
        const pa = g.getAttribute('position') as THREE.BufferAttribute;
        for (let v = 0; v < pa.count; v++) {
          this.v.copy(p).addScaledVector(e1, pa.getX(v) * 2.6).addScaledVector(e2, pa.getY(v) * 2.6).normalize();
          this.v.multiplyScalar(R + ground(this.v.x, this.v.y, this.v.z) + 0.04);
          pa.setXYZ(v, this.v.x, this.v.y, this.v.z);
        }
        g.computeVertexNormals();
        g.computeBoundingSphere();
        const mesh = new THREE.Mesh(g, dm);
        mesh.renderOrder = 2;
        this.group.add(mesh);
        this.pots.push({ p, up, e1, e2 });
      }
      const bm = new THREE.MeshStandardNodeMaterial({ roughness: 0.08, metalness: 0 });
      bm.colorNode = vec3(0.03, 0.022, 0.014);
      bm.name = 'mud-bubble';
      this.bubbles = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), bm, this.pots.length * BUBBLES);
      this.bubbles.frustumCulled = false;
      this.bubbles.name = 'mud-bubbles';
      this.group.add(this.bubbles);
      const ring = new THREE.RingGeometry(0.85, 1, 24);
      this.ringFade = new THREE.InstancedBufferAttribute(new Float32Array(this.pots.length * BUBBLES), 1);
      ring.setAttribute('iFade', this.ringFade);
      const rm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
      rm.colorNode = vec3(0.16, 0.13, 0.1);
      rm.opacityNode = attribute('iFade', 'float');
      rm.name = 'mud-ring';
      this.rings = new THREE.InstancedMesh(ring, rm, this.pots.length * BUBBLES);
      this.rings.frustumCulled = false;
      this.rings.renderOrder = 3;
      this.rings.name = 'mud-rings';
      this.group.add(this.rings);
    }

    // ---- ghost lights
    if (mire.lights.length) {
      for (const lt of mire.lights) {
        const up = dirOf(lt.face, lt.i, lt.j);
        const [e1, e2] = frame(up);
        this.lights.push({ p: up.clone().multiplyScalar(R + Math.max(0, ground(up.x, up.y, up.z))), up, e1, e2 });
      }
      const quad = new THREE.PlaneGeometry(1, 1);
      this.wispFade = new THREE.InstancedBufferAttribute(new Float32Array(this.lights.length * WISPS), 1);
      quad.setAttribute('iFade', this.wispFade);
      // (No fog: added light in fog would draw the whole square.)
      const gm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
      const gd: N = length(uv().sub(vec2(0.5))).mul(2);
      const core: N = smoothstep(0.12, 0.0, gd);
      const halo: N = smoothstep(1.0, 0.0, gd).pow(2.2);
      gm.colorNode = mix(vec3(0.35, 0.95, 0.75), vec3(0.9, 1.0, 0.95), core).mul(halo.mul(0.9).add(core.mul(1.6))).mul(attribute('iFade', 'float')).mul(float(1.6));
      gm.name = 'ghost-light';
      this.wisps = new THREE.InstancedMesh(quad, gm, this.lights.length * WISPS);
      this.wisps.frustumCulled = false;
      this.wisps.renderOrder = 5;
      this.wisps.name = 'ghost-lights';
      this.group.add(this.wisps);
    }
  }

  /** Each frame: the bubbles swell and burst, their rings spread; the ghost lights drift (seen only at night). */
  update(now: number, camera: THREE.Camera, sunDir: THREE.Vector3): void {
    const b = this.bubbles, rg = this.rings, rf = this.ringFade;
    if (b && rg && rf) {
      const F = rf.array as Float32Array;
      let n = 0;
      for (let k = 0; k < this.pots.length; k++) {
        const pt = this.pots[k];
        for (let i = 0; i < BUBBLES; i++, n++) {
          const h1 = hash(k * 17 + i * 3.1), h2 = hash(k * 5 + i * 7.3), h3 = hash(k * 11 + i * 1.7);
          const life = 2.2 + h1 * 2.5;
          const a = ((now + h2 * 9) % (life + 1.2)) / life; // 0..1 swelling, then 1..~1.5 the ring
          const ang = h3 * Math.PI * 2, rr = Math.sqrt(h2) * 1.6;
          this.v.copy(pt.p).addScaledVector(pt.e1, Math.cos(ang) * rr).addScaledVector(pt.e2, Math.sin(ang) * rr).normalize();
          this.v.multiplyScalar(R + this.ground(this.v.x, this.v.y, this.v.z) + 0.04);
          const size = a < 1 ? (0.06 + 0.24 * h1) * Math.pow(a, 0.6) : 0;
          this.q.setFromRotationMatrix(this.m.makeBasis(pt.e1, pt.up, this.v2.copy(pt.e2).negate()));
          this.m.compose(this.v, this.q, this.s.set(size, size * 0.8, size));
          b.setMatrixAt(n, this.m);
          const ra = a >= 1 ? (a - 1) * life : 0;
          const rs = 0.1 + ra * 0.8;
          this.q.setFromRotationMatrix(this.m.makeBasis(pt.e1, pt.e2, pt.up));
          this.m.compose(this.v.addScaledVector(pt.up, 0.005), this.q, this.s.set(rs, rs, rs));
          rg.setMatrixAt(n, this.m);
          F[n] = a >= 1 ? Math.max(0, 1 - ra / 1.0) * 0.6 : 0;
        }
      }
      b.instanceMatrix.needsUpdate = true;
      rg.instanceMatrix.needsUpdate = true;
      rf.needsUpdate = true;
    }
    const w = this.wisps, wf = this.wispFade;
    if (w && wf) {
      const F = wf.array as Float32Array;
      let n = 0;
      for (let k = 0; k < this.lights.length; k++) {
        const lt = this.lights[k];
        // Night here: the sun under this spot's horizon.
        const night = Math.min(1, Math.max(0, (0.08 - sunDir.dot(lt.up)) / 0.25));
        for (let i = 0; i < WISPS; i++, n++) {
          const h1 = hash(k * 13 + i * 2.9), h2 = hash(k * 3 + i * 5.7);
          const t = now * (0.05 + 0.04 * h1) + h2 * 20;
          const x = Math.sin(t * 1.3 + i) * 5 + Math.sin(t * 0.37 + h1 * 6) * 3;
          const y = Math.cos(t * 0.9 + i * 2) * 5 + Math.sin(t * 0.53) * 2;
          const hgt = 0.7 + 0.6 * Math.sin(t * 2.1 + i) * 0.5 + h1 * 0.8;
          this.v.copy(lt.p).addScaledVector(lt.e1, x).addScaledVector(lt.e2, y).addScaledVector(lt.up, hgt);
          // A slow breathing glow, now and then going out.
          const pulse = 0.55 + 0.45 * Math.sin(now * (0.7 + h2) + i * 2.3);
          const out = Math.max(0, Math.sin(now * 0.11 + h1 * 9)) > 0.15 ? 1 : 0.15;
          F[n] = night * pulse * out;
          const size = night > 0 ? 1.0 + 0.5 * h2 : 0;
          this.m.compose(this.v, camera.quaternion, this.s.set(size, size, size));
          w.setMatrixAt(n, this.m);
        }
      }
      w.instanceMatrix.needsUpdate = true;
      wf.needsUpdate = true;
    }
  }
}

/** A giant lily pad, radius 1 (x, z; y up): flat, a notch to the middle, its rim turned up in a low wall. */
function padGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], uvs: number[] = [], rim: number[] = [], idx: number[] = [];
  const A = 40, RINGS = [0, 0.3, 0.6, 0.85, 0.94, 0.985, 1.0];
  const LIFT = [0.0, 0.004, 0.008, 0.012, 0.02, 0.06, 0.11];
  const notch = 0.09;
  for (let r = 0; r < RINGS.length; r++)
    for (let a = 0; a <= A; a++) {
      const ang = notch + (a / A) * (Math.PI * 2 - 2 * notch);
      const rr = RINGS[r];
      // The notch: a thin slit from the edge to the middle.
      const x = Math.cos(ang) * rr, z = Math.sin(ang) * rr;
      pos.push(x, LIFT[r], z);
      uvs.push(x * 0.5 + 0.5, z * 0.5 + 0.5);
      rim.push(r >= RINGS.length - 2 ? 1 : 0);
    }
  const W = A + 1;
  for (let r = 0; r < RINGS.length - 1; r++)
    for (let a = 0; a < A; a++) {
      const i0 = r * W + a;
      idx.push(i0, i0 + W, i0 + 1, i0 + 1, i0 + W, i0 + W + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('rim', new THREE.Float32BufferAttribute(rim, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function loadTex(name: string): THREE.Texture {
  const t = new KeptTextureLoader().load(`${import.meta.env.BASE_URL}textures/landmarks/${name}`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function hash(x: number): number {
  const s = Math.sin(x * 127.1 + 311.7) * 43758.5453;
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
