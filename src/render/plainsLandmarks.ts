import * as THREE from 'three/webgpu';
import { KeptTextureLoader } from './keptTexture';
import { attribute, mix, smoothstep, texture, uv, vec3, positionWorld, fract, sin, float } from 'three/tsl';
import { R } from './terrainMath';
import { cubePos, spherifyInt } from '../sim/cube';
import { GRID_N } from '../sim/planetConstants';
import { KIND_ICE, KIND_SPIKE, KIND_TERMITE, type BoulderList } from '../sim/boulders';
import type { TundraShapes } from '../sim/tundra';
import { Parts } from './jungleLandmarks';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;

const CELL_M = ((Math.PI / 2) * R) / GRID_N;

/** A lumpy closed column (rings of `around` round a centre line up `up`), radius per ring. */
function column(parts: { pos: number[]; nor: number[]; uv: number[]; idx: number[]; tint: number[] }, base: THREE.Vector3, up: THREE.Vector3, lean: THREE.Vector3, heights: number[], radii: number[], around: number, seed: number, lump: number, tint: number): void {
  const e1 = new THREE.Vector3(0, 0, 1).cross(up);
  if (e1.lengthSq() < 1e-6) e1.set(1, 0, 0).cross(up);
  e1.normalize();
  const e2 = new THREE.Vector3().crossVectors(up, e1);
  const b0 = parts.pos.length / 3;
  const q = new THREE.Vector3(), n = new THREE.Vector3();
  for (let r = 0; r < heights.length; r++) {
    const h = heights[r], t = h / heights[heights.length - 1];
    const c = base.clone().addScaledVector(up, h).addScaledVector(lean, h * h * 0.04);
    for (let a = 0; a <= around; a++) {
      const ang = (a / around) * Math.PI * 2;
      const bump = 1 + lump * (Math.sin(ang * 3 + seed + r * 1.3) * 0.5 + Math.sin(ang * 5 - seed * 2 + r * 0.7) * 0.5);
      n.copy(e1).multiplyScalar(Math.cos(ang)).addScaledVector(e2, Math.sin(ang));
      q.copy(c).addScaledVector(n, radii[r] * bump);
      parts.pos.push(q.x, q.y, q.z);
      n.addScaledVector(up, 0.3).normalize();
      parts.nor.push(n.x, n.y, n.z);
      parts.uv.push(a / around * 2, t * 2);
      parts.tint.push(tint);
    }
  }
  const W = around + 1;
  for (let r = 0; r < heights.length - 1; r++)
    for (let a = 0; a < around; a++) {
      const i0 = b0 + r * W + a;
      parts.idx.push(i0, i0 + 1, i0 + W, i0 + 1, i0 + W + 1, i0 + W);
    }
}

function geometryOf(p: { pos: number[]; nor: number[]; uv: number[]; idx: number[]; tint: number[] }, normals = false): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(p.nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(p.uv, 2));
  g.setAttribute('tint', new THREE.Float32BufferAttribute(p.tint, 1));
  g.setIndex(p.idx);
  if (normals) g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/**
 * Step 88: the savanna's and tundra's landmarks drawn (render only; the rules place them, src/sim/savanna.ts,
 * src/sim/tundra.ts, src/sim/boulders.ts KIND_TERMITE / KIND_ICE / KIND_SPIKE). Table Rock and the Great Waterhole are
 * the ground and the water themselves. Drawn here:
 *  - Termite towers: tall, knobbly, fluted spires of red clay, a chimney or two on their flanks.
 *  - Ice boulders and ice spikes: old blue ice, pale and frosted on top, clear and dark below.
 *  - The Frozen Falls: a fluted curtain of ice down the crag's face, bulging out over the frozen pool, icicles at the lip.
 *  - The Glacier Tongue: a skin of white glacier ice over it, blue in the crevasses and on the ice cliff at the sea.
 *  - Frozen tusks: a pair of huge curved ivory tusks and the dome of a skull, half sunk in the ground.
 */
export class PlainsLandmarksView {
  readonly group = new THREE.Group();

  constructor(list: BoulderList, tundra: TundraShapes | null, ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'plains-landmarks';
    const loader = new KeptTextureLoader();
    const tex = (name: string): THREE.Texture => {
      const t = loader.load(`${import.meta.env.BASE_URL}textures/landmarks/${name}`);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    };
    const dirOf = (f: number, i: number, j: number): THREE.Vector3 => {
      const s = spherifyInt(cubePos(f, i, j));
      return new THREE.Vector3(s[0], s[1], s[2]).normalize();
    };
    const at = (d: THREE.Vector3, lift: number): THREE.Vector3 => d.clone().normalize().multiplyScalar(R + ground(d.x, d.y, d.z) + lift);
    const clay = { pos: [] as number[], nor: [] as number[], uv: [] as number[], idx: [] as number[], tint: [] as number[] };
    const ice = { pos: [] as number[], nor: [] as number[], uv: [] as number[], idx: [] as number[], tint: [] as number[] };
    for (let k = 0; k < list.count; k++) {
      const kind = list.kind[k];
      if (kind !== KIND_TERMITE && kind !== KIND_ICE && kind !== KIND_SPIKE) continue;
      const up = new THREE.Vector3(list.pos[k * 3], list.pos[k * 3 + 1], list.pos[k * 3 + 2]).normalize();
      const base = at(up, -0.15);
      const rad = list.diamCm[k] / 200, tall = list.liftCm[k] / 100;
      const yaw = (list.yaw[k] / 256) * Math.PI * 2;
      const e1 = new THREE.Vector3(0, 0, 1).cross(up);
      if (e1.lengthSq() < 1e-6) e1.set(1, 0, 0).cross(up);
      e1.normalize();
      const e2 = new THREE.Vector3().crossVectors(up, e1);
      const lean = e1.clone().multiplyScalar(Math.cos(yaw)).addScaledVector(e2, Math.sin(yaw));
      if (kind === KIND_TERMITE) {
        // A spire: a broad buttressed foot, narrowing in steps, a rounded knobbly top.
        const hs: number[] = [], rs: number[] = [];
        const S = 10;
        for (let r = 0; r <= S; r++) {
          const t = r / S;
          hs.push(t * tall);
          rs.push(r === S ? 0.05 : rad * (1.15 - 0.85 * Math.pow(t, 0.8)) * (1 + 0.08 * Math.sin(r * 2.1 + k)));
        }
        column(clay, base, up, lean.clone().multiplyScalar(0.3 / Math.max(1, tall)), hs, rs, 12, k * 1.7, 0.16, (k % 5) / 5);
        // A chimney or two on its flank.
        for (let c = 0; c < 2; c++) {
          const a = yaw + c * 2.4 + 1;
          const off = e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a)).multiplyScalar(rad * 0.75);
          const t2 = tall * (0.35 + 0.2 * c);
          column(clay, base.clone().add(off), up, off.clone().normalize().multiplyScalar(0.2), [0, t2 * 0.5, t2 * 0.9, t2], [rad * 0.4, rad * 0.3, rad * 0.16, 0.03], 8, k + c * 9, 0.14, (k % 5) / 5);
        }
      } else if (kind === KIND_ICE) {
        // A lump of old ice: a squashed, faceted boulder, half sunk.
        const hs: number[] = [], rs: number[] = [];
        const S = 7;
        for (let r = 0; r <= S; r++) {
          const t = r / S;
          hs.push(-rad * 0.3 + t * rad * 1.45);
          rs.push(r === S ? 0.04 : rad * Math.sqrt(Math.max(0.02, 1 - (t * 1.1 - 0.15) ** 2)));
        }
        column(ice, base, up, lean.clone().multiplyScalar(0.05), hs, rs, 9, k * 2.3, 0.18, 0.2);
      } else {
        // An ice spike: a narrow, sharp, leaning blade.
        column(ice, base, up, lean.clone().multiplyScalar(0.06), [0, tall * 0.35, tall * 0.7, tall], [rad, rad * 0.7, rad * 0.35, 0.01], 6, k * 3.1, 0.25, 0.6);
      }
    }
    const clayMap = tex('termite.jpg');
    const iceMap = tex('clearice.jpg');
    const snowMap = tex('glacier.jpg');
    if (clay.pos.length) {
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
      const c: N = texture(clayMap, uv());
      m.colorNode = c.rgb.mul(mix(vec3(0.95, 0.9, 0.85), vec3(1.1, 1.0, 0.92), attribute('tint', 'float')));
      m.name = 'termite-clay';
      const mesh = new THREE.Mesh(geometryOf(clay, true), m);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = 'termite-towers';
      this.group.add(mesh);
    }
    // Ice: clear, dark blue-green ice, frosted white where it faces up (snow and rime settle on top).
    const iceMat = (name: string): THREE.MeshStandardNodeMaterial => {
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.2, metalness: 0 });
      const clear: N = texture(iceMap, uv()).rgb.mul(vec3(1.25, 1.45, 1.6)).add(vec3(0.05, 0.1, 0.14));
      const frost: N = texture(snowMap, uv().mul(0.7)).rgb.mul(vec3(0.97, 1.0, 1.04));
      const upness: N = attribute('frost', 'float');
      m.colorNode = mix(clear, frost, smoothstep(0.35, 0.8, upness));
      m.roughnessNode = mix(float(0.12), float(0.6), smoothstep(0.35, 0.8, upness));
      m.name = name;
      return m;
    };
    const frostOf = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
      // How much each vertex faces up (its own local up: away from the planet's middle).
      const p = g.getAttribute('position'), n = g.getAttribute('normal');
      const out = new Float32Array(p.count);
      const v = new THREE.Vector3(), nn = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) {
        v.set(p.getX(i), p.getY(i), p.getZ(i)).normalize();
        nn.set(n.getX(i), n.getY(i), n.getZ(i));
        out[i] = Math.max(0, nn.dot(v));
      }
      g.setAttribute('frost', new THREE.BufferAttribute(out, 1));
      return g;
    };
    if (ice.pos.length) {
      const mesh = new THREE.Mesh(frostOf(geometryOf(ice, true)), iceMat('ice-rocks'));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = 'ice-rocks';
      this.group.add(mesh);
    }
    if (!tundra) return;
    // ---- the Frozen Falls
    const fl = tundra.frozenFalls;
    if (fl) {
      const lipD = dirOf(fl.face, fl.ci, fl.cj), outD = dirOf(fl.face, fl.ci + fl.di, fl.cj + fl.dj);
      const up = lipD.clone();
      const fwd = outD.clone().sub(lipD);
      fwd.addScaledVector(up, -fwd.dot(up)).normalize();
      const side = new THREE.Vector3().crossVectors(up, fwd).normalize();
      const top = fl.lipCm / 100, bottom = fl.poolCm / 100;
      const drop = top - bottom;
      const p0 = lipD.clone().multiplyScalar(R + top).addScaledVector(fwd, 0.4);
      const ROWS = 24, COLS = 22;
      const width = 9;
      const pos: number[] = [], nor: number[] = [], uvs: number[] = [], idx: number[] = [], tint: number[] = [];
      for (let a = 0; a <= ROWS; a++) {
        const t = a / ROWS;
        // Straight down the face, held off it, bulging out in a skirt at the foot where it piled up on the pool.
        const out = 0.5 + 0.4 * Math.sin(t * Math.PI) + Math.pow(t, 3) * 3.2;
        for (let b = 0; b <= COLS; b++) {
          const x = b / COLS - 0.5;
          const w = width * (0.75 + 0.5 * t) * (1 - 0.15 * Math.abs(Math.sin(t * 5)));
          // Flutes: vertical ridges of ice, deeper in the middle of the curtain.
          const flute = 0.6 * Math.abs(Math.sin(x * 26 + Math.sin(t * 3) * 0.8)) * (1 - Math.abs(x) * 1.4);
          const q = p0.clone().addScaledVector(up, -drop * t).addScaledVector(side, x * w).addScaledVector(fwd, (out + flute) * (1 - Math.abs(x) * 0.9));
          // Never inside the rock.
          const qd = q.clone().normalize();
          const g = ground(qd.x, qd.y, qd.z);
          if (q.length() < R + g + 0.15) q.copy(qd.multiplyScalar(R + g + 0.15));
          pos.push(q.x, q.y, q.z);
          nor.push(fwd.x, fwd.y, fwd.z);
          uvs.push((x + 0.5) * 2, t * drop / 3);
          tint.push(Math.min(1, flute / 0.45));
        }
      }
      for (let a = 0; a < ROWS; a++)
        for (let b = 0; b < COLS; b++) {
          const i0 = a * (COLS + 1) + b;
          idx.push(i0, i0 + COLS + 1, i0 + 1, i0 + 1, i0 + COLS + 1, i0 + COLS + 2);
        }
      const icicles = { pos, nor, uv: uvs, idx, tint };
      // Icicles along the lip and down the curtain's edges.
      for (let n = 0; n < 26; n++) {
        const x = (n / 25 - 0.5) * (width + 3), len = 0.6 + 2.2 * Math.abs(Math.sin(n * 2.7)) + (Math.abs(x) < width / 2 ? 0 : 0.8);
        const b = lipD.clone().multiplyScalar(R + top + 0.1).addScaledVector(side, x).addScaledVector(fwd, 0.25);
        column(icicles, b, up.clone().negate(), new THREE.Vector3(), [0, len * 0.5, len], [0.18, 0.1, 0.01], 6, n, 0.1, 0);
      }
      const g = frostOf(geometryOf(icicles, true));
      // The curtain: deep blue-green ice in the grooves, white rime on the flutes' ridges.
      const fm = new THREE.MeshStandardNodeMaterial({ roughness: 0.25, metalness: 0 });
      const deepIce: N = texture(iceMap, uv().mul(vec3(1, 0.5, 0).xy)).rgb.mul(vec3(0.75, 1.2, 1.5)).add(vec3(0.02, 0.12, 0.22));
      const rime: N = texture(snowMap, uv().mul(0.6)).rgb.mul(vec3(0.95, 1.0, 1.05));
      fm.colorNode = mix(deepIce, rime, smoothstep(0.45, 1.0, attribute('tint', 'float')).mul(0.75));
      fm.roughnessNode = mix(float(0.15), float(0.55), attribute('tint', 'float'));
      fm.name = 'frozen-falls';
      const mesh = new THREE.Mesh(g, fm);
      (mesh.material as THREE.Material).side = THREE.DoubleSide;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = 'frozen-falls';
      this.group.add(mesh);
    }
    // ---- the Glacier Tongue: an ice skin over it (half-cell grid in its own frame), blue where the ice is cut.
    const gl = tundra.glacier;
    if (gl) {
      const STEP = 0.34;
      const T0 = -1.2, T1 = gl.lenCells + 0.5, W = gl.halfCells + 1.4;
      const nt = Math.round((T1 - T0) / STEP), nw = Math.round((2 * W) / STEP);
      const o = dirOf(gl.face, gl.ci, gl.cj);
      const ti = dirOf(gl.face, gl.ci + gl.di, gl.cj + gl.dj).sub(o), wi = dirOf(gl.face, gl.ci - gl.dj, gl.cj + gl.di).sub(o);
      const pos: number[] = [], uvs: number[] = [], deep: number[] = [], edge: number[] = [], idx: number[] = [];
      const hAt = (t: number, w: number): number => { const d = o.clone().addScaledVector(ti, t).addScaledVector(wi, w).normalize(); return ground(d.x, d.y, d.z); };
      for (let a = 0; a <= nt; a++)
        for (let b = 0; b <= nw; b++) {
          const t = T0 + a * STEP, w = -W + b * STEP;
          const d = o.clone().addScaledVector(ti, t).addScaledVector(wi, w).normalize();
          const h = ground(d.x, d.y, d.z);
          const q = d.multiplyScalar(R + Math.max(h, -3) + 0.06);
          pos.push(q.x, q.y, q.z);
          uvs.push((w * CELL_M) / 6, (t * CELL_M) / 6);
          // Deep: how far below the ice round it this point lies (a crevasse or the cliff face).
          const around = Math.max(hAt(t - 1, w), hAt(t + 1, w), hAt(t, w - 1), hAt(t, w + 1));
          deep.push(Math.min(1, Math.max(0, (around - h - 0.6) / 3)));
          // Fade out at the sides and the back (ice into snow).
          edge.push(Math.min(1, Math.max(0, (Math.abs(w) - gl.halfCells + 0.3) / 1.1, (t - gl.lenCells + 2.5) / 3)));
        }
      for (let a = 0; a < nt; a++)
        for (let b = 0; b < nw; b++) {
          const i0 = a * (nw + 1) + b;
          idx.push(i0, i0 + nw + 1, i0 + 1, i0 + 1, i0 + nw + 1, i0 + nw + 2);
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setAttribute('deep', new THREE.Float32BufferAttribute(deep, 1));
      g.setAttribute('edge', new THREE.Float32BufferAttribute(edge, 1));
      g.setIndex(idx);
      g.computeVertexNormals();
      // Held off the ground along its own normal (on the ice cliff and the crevasse walls a lift straight up does nothing,
      // and the rock under it showed through).
      {
        const pa = g.getAttribute('position'), na = g.getAttribute('normal');
        for (let i = 0; i < pa.count; i++) pa.setXYZ(i, pa.getX(i) + na.getX(i) * 0.35, pa.getY(i) + na.getY(i) * 0.35, pa.getZ(i) + na.getZ(i) * 0.35);
        g.computeVertexNormals();
      }
      g.computeBoundingSphere();
      const m = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.45, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
      const surface: N = texture(snowMap, uv()).rgb.mul(vec3(0.92, 0.98, 1.06));
      // Blue ice in the cuts: clearer and deeper blue the deeper, with the old layers showing as bands.
      const bands: N = fract(sin(positionWorld.length().mul(3.1)).mul(43.7)).mul(0.15).add(0.85);
      const blue: N = texture(iceMap, uv().mul(1.5)).rgb.mul(vec3(1.5, 2.1, 2.5)).add(vec3(0.05, 0.16, 0.24)).mul(bands);
      const dp: N = attribute('deep', 'float');
      m.colorNode = mix(surface, blue, smoothstep(0.05, 0.5, dp));
      m.roughnessNode = mix(float(0.5), float(0.15), smoothstep(0.05, 0.5, dp));
      m.opacityNode = float(1).sub(smoothstep(0.0, 1.0, attribute('edge', 'float')));
      m.name = 'glacier-ice';
      const mesh = new THREE.Mesh(g, m);
      mesh.receiveShadow = true;
      mesh.renderOrder = 1;
      mesh.name = 'glacier';
      this.group.add(mesh);
    }
    // ---- frozen tusks
    if (tundra.tusks.length) {
      const bones = new Parts();
      let s = 0x7a5c;
      const rnd = (): number => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
      for (const tk of tundra.tusks) {
        const c = dirOf(tk.face, tk.ci, tk.cj);
        const up = c.clone();
        const e1 = new THREE.Vector3(0, 0, 1).cross(up);
        if (e1.lengthSq() < 1e-6) e1.set(1, 0, 0).cross(up);
        e1.normalize();
        const e2 = new THREE.Vector3().crossVectors(up, e1);
        const a = rnd() * Math.PI * 2;
        const fwd = e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a));
        const sd = new THREE.Vector3().crossVectors(up, fwd);
        const base = at(c, -0.3);
        // The skull: a low dome, mostly buried.
        const dome: THREE.Vector3[] = [], dr: number[] = [];
        for (let n = 0; n <= 6; n++) { const t = n / 6; dome.push(base.clone().addScaledVector(fwd, -1.6 + t * 2.4).addScaledVector(up, 0.1)); dr.push(Math.sin(Math.PI * Math.min(1, t * 1.05)) * 1.0 + 0.05); }
        bones.tube(dome, dr, up, 12, 1, 0.08);
        // The tusks: long, thick at the root, sweeping out, up and curling back in toward each other.
        for (const sgn of [-1, 1]) {
          const pts: THREE.Vector3[] = [], rad: number[] = [];
          const len = 5.5 + rnd() * 1.5;
          for (let n = 0; n <= 16; n++) {
            const t = n / 16, ang = t * 2.3;
            const p = base.clone().addScaledVector(fwd, 0.6 + Math.sin(ang) * len * 0.55).addScaledVector(up, -0.1 + (1 - Math.cos(ang)) * len * 0.42).addScaledVector(sd, sgn * (0.55 + Math.sin(t * Math.PI) * 0.9 - t * t * 0.9));
            pts.push(p);
            rad.push(0.26 * (1 - 0.82 * t) + 0.02);
          }
          bones.tube(pts, rad, up, 10, 1, 0.03);
        }
      }
      const bm = new THREE.MeshStandardNodeMaterial({ roughness: 0.6, metalness: 0 });
      const bc: N = texture(tex('bone.jpg'), uv()).rgb;
      bm.colorNode = mix(bc.mul(vec3(0.95, 0.88, 0.74)), vec3(0.92, 0.95, 0.98), smoothstep(0.5, 0.9, attribute('moss', 'float')).mul(0.6));
      bm.name = 'frozen-tusks';
      const mesh = new THREE.Mesh(bones.geometry(), bm);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = 'frozen-tusks';
      this.group.add(mesh);
    }
  }
}
