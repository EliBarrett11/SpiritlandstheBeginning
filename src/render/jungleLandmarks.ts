import * as THREE from 'three/webgpu';
import { KeptTextureLoader } from './keptTexture';
import { attribute, float, floor, fract, length, mix, sin, smoothstep, texture, uv, vec2, vec3 } from 'three/tsl';
import { R } from './terrainMath';
import { seaTime } from './sea';
import { cubePos, spherifyInt } from '../sim/cube';
import { GRID_N } from '../sim/planetConstants';
import { cutDepth } from './cutDepth';
import { JUNGLE_MARKS, type JungleShapes } from '../sim/jungle';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;

const CELL_M = ((Math.PI / 2) * R) / GRID_N;
const MIST = 40;
const MIST_LIFE = 5;

/** Vertex lists for one merged mesh, with a moss weight per vertex (how much it faces up). */
export class Parts {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  moss: number[] = [];
  idx: number[] = [];
  /** A tube along points (radius per point), rings of sides vertices; moss from each vertex normal against up. */
  tube(pts: THREE.Vector3[], rad: number[], up: THREE.Vector3, sides = 9, uScale = 1, bump = 0): void {
    const base = this.pos.length / 3;
    const t = new THREE.Vector3(), n1 = new THREE.Vector3(), n2 = new THREE.Vector3(), q = new THREE.Vector3(), nn = new THREE.Vector3();
    let along = 0;
    for (let a = 0; a < pts.length; a++) {
      if (a > 0) along += pts[a].distanceTo(pts[a - 1]);
      t.copy(pts[Math.min(pts.length - 1, a + 1)]).sub(pts[Math.max(0, a - 1)]).normalize();
      n1.copy(up).cross(t);
      if (n1.lengthSq() < 1e-6) n1.set(1, 0, 0).cross(t);
      n1.normalize();
      n2.crossVectors(t, n1);
      for (let s = 0; s <= sides; s++) {
        const ang = (s / sides) * Math.PI * 2;
        nn.copy(n1).multiplyScalar(Math.cos(ang)).addScaledVector(n2, Math.sin(ang));
        q.copy(pts[a]).addScaledVector(nn, rad[a] * (1 + bump * (Math.sin(ang * 3 + a * 0.9) * 0.6 + Math.sin(ang * 7 - a * 1.7) * 0.4)));
        this.pos.push(q.x, q.y, q.z);
        this.nor.push(nn.x, nn.y, nn.z);
        this.uv.push((s / sides) * uScale * Math.max(1, rad[a] * 4), along / 1.5);
        this.moss.push(Math.max(0, nn.dot(up)));
      }
    }
    const W = sides + 1;
    for (let a = 0; a < pts.length - 1; a++)
      for (let s = 0; s < sides; s++) {
        const i0 = base + a * W + s;
        this.idx.push(i0, i0 + 1, i0 + W, i0 + 1, i0 + W + 1, i0 + W);
      }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('moss', new THREE.Float32BufferAttribute(this.moss, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/**
 * Step 87: the jungle's landmarks drawn (render only; the rules place them and their obstacles, src/sim/jungle.ts
 * placeJungleLandmarks and src/sim/boulders.ts KIND_LOG / KIND_ROOT / KIND_FIG).
 *  - The Strangler Fig: a giant fig grown round a long-dead host. A hollow cage of twisted grey-brown roots, a door
 *    gap on one side, buttresses flaring over the ground, limbs spreading into a broad dark-green crown ~30 m up.
 *  - The Green Spires: falls pouring down the inner faces of the three spires, spray drifting in the gap.
 *  - Mossy fallen trunks with their root plates, root arches (a knot of roots arching over a path) and giant stinking
 *    flowers (five fleshy, warty, liver-red petals round a dark bowl, wider than a man is tall).
 */
export class JungleLandmarksView {
  readonly group = new THREE.Group();
  private readonly puffs: THREE.InstancedMesh | null = null;
  private readonly fade: THREE.InstancedBufferAttribute | null = null;
  private readonly feet: { p: THREE.Vector3; up: THREE.Vector3; out: THREE.Vector3 }[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly s = new THREE.Vector3();
  private readonly v = new THREE.Vector3();

  constructor(jungle: JungleShapes | null, ground: (x: number, y: number, z: number) => number) {
    this.group.name = 'jungle-landmarks';
    if (!jungle) return;
    const dirOf = (f: number, i: number, j: number): THREE.Vector3 => {
      const s = spherifyInt(cubePos(f, i, j));
      return new THREE.Vector3(s[0], s[1], s[2]).normalize();
    };
    const at = (d: THREE.Vector3, lift: number): THREE.Vector3 => d.clone().normalize().multiplyScalar(R + ground(d.x, d.y, d.z) + lift);
    const loader = new KeptTextureLoader();
    const tex = (name: string, srgb = true): THREE.Texture => {
      const t = loader.load(`${import.meta.env.BASE_URL}textures/landmarks/${name}`);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    };
    const barkMat = (map: THREE.Texture, tint: [number, number, number], mossy: number, name: string): THREE.MeshStandardNodeMaterial => {
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
      const c: N = texture(map, uv()).rgb.mul(vec3(...tint));
      const lum: N = c.dot(vec3(0.3, 0.55, 0.15));
      // Moss in patches on the upper side (a coarse look-up of the bark itself as the patch noise), its own grain.
      const patch: N = smoothstep(0.35, 0.6, texture(map, uv().mul(0.23).add(vec2(0.37, 0.11))).g.add(attribute('moss', 'float').mul(0.35)));
      const moss: N = vec3(0.07, 0.11, 0.03).mul(lum.mul(2.2).add(0.35));
      m.colorNode = mix(c, moss, smoothstep(0.3, 0.85, attribute('moss', 'float')).mul(patch).mul(mossy));
      m.name = name;
      return m;
    };
    const figBark = tex('figbark.jpg');
    const mossBark = tex('mossbark.jpg');
    const rnd = mulberry(0x5f1c);
    // ---- mossy fallen trunks and root arches (one mesh)
    const logs = new Parts();
    for (const l of jungle.logs) {
      const a = dirOf(l.face, l.ci, l.cj), b = dirOf(l.face, l.ci + l.di * l.cells, l.cj + l.dj * l.cells);
      const up = a.clone().add(b).normalize();
      const pts: THREE.Vector3[] = [], rad: number[] = [];
      const S = 14;
      for (let k = 0; k <= S; k++) {
        const t = k / S;
        const d = a.clone().lerp(b, t);
        const r = 0.78 - 0.2 * t + 0.04 * Math.sin(k * 2.3);
        pts.push(at(d, r * 0.72));
        rad.push(r);
      }
      logs.tube(pts, rad, up, 16, 2, 0.07);
      // The roots torn up at the foot: a fan of thick roots splaying out of the trunk's end, ends in the ground.
      const ax = pts[1].clone().sub(pts[0]).normalize();
      const sd = new THREE.Vector3().crossVectors(up, ax).normalize();
      for (let n = 0; n < 11; n++) {
        const ang = (n / 11) * Math.PI * 2 + rnd() * 0.3;
        const out = sd.clone().multiplyScalar(Math.cos(ang)).addScaledVector(up, Math.sin(ang));
        const len = 1.4 + rnd() * 1.2;
        const p0 = pts[0].clone().addScaledVector(ax, 0.3);
        const p1 = p0.clone().addScaledVector(out, len * 0.5).addScaledVector(ax, -0.4);
        const p2 = p0.clone().addScaledVector(out, len).addScaledVector(ax, -0.5 - rnd() * 0.6);
        const p3 = p2.clone().addScaledVector(out, 0.5).addScaledVector(ax, -0.2).addScaledVector(up, -0.4);
        logs.tube([p0, p1, p2, p3], [0.32, 0.22, 0.12, 0.03], up, 7, 1, 0.1);
      }
      // Two broken branch stubs, short and ragged.
      for (let n = 0; n < 2; n++) {
        const p0 = pts[5 + n * 4].clone();
        const out = up.clone().multiplyScalar(0.5 + 0.4 * rnd()).add(sd.clone().multiplyScalar((n ? -1 : 1) * (0.6 + 0.3 * rnd()))).normalize();
        logs.tube([p0, p0.clone().addScaledVector(out, 0.7), p0.clone().addScaledVector(out, 1.0 + rnd() * 0.3), p0.clone().addScaledVector(out, 1.05 + rnd() * 0.3)], [0.26, 0.21, 0.17, 0.04], up, 7, 1, 0.15);
      }
    }
    for (const r of jungle.roots) {
      const c = dirOf(r.face, r.ci, r.cj), fa = dirOf(r.face, r.ci - r.di, r.cj - r.dj), fb = dirOf(r.face, r.ci + r.di, r.cj + r.dj);
      const up = c.clone();
      const side = new THREE.Vector3().crossVectors(up, fb.clone().sub(fa)).normalize();
      for (let n = 0; n < 5; n++) {
        const off = (n - 2) * 0.42, tw = rnd() * 6.28, h = 3.4 + rnd() * 1.2;
        const pts: THREE.Vector3[] = [], rad: number[] = [];
        const S = 22;
        for (let k = 0; k <= S; k++) {
          const t = k / S;
          // Feet spread a little wider than the arch, a wobble and twist along it.
          const d = fa.clone().lerp(fb, -0.12 + t * 1.24).normalize();
          const lift = Math.sin(Math.PI * Math.min(1, Math.max(0, t))) * h - 0.25;
          const p = at(d, Math.max(-0.2, lift)).addScaledVector(side, off * (1 + 0.6 * (1 - Math.sin(Math.PI * Math.min(1, Math.max(0, t))))) + 0.45 * Math.sin(t * 7 + tw));
          pts.push(p);
          rad.push((0.2 + 0.08 * Math.sin(n * 3 + k)) * (1 + 0.6 * (1 - Math.sin(Math.PI * t))));
        }
        logs.tube(pts, rad, up, 8);
      }
    }
    if (logs.pos.length) {
      const mesh = new THREE.Mesh(logs.geometry(), barkMat(mossBark, [0.6, 0.55, 0.48], 0.9, 'jungle-logs'));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = 'jungle-logs';
      this.group.add(mesh);
    }
    // ---- the Strangler Fig
    const fg = jungle.fig;
    if (fg) {
      const c = dirOf(fg.face, fg.ci, fg.cj);
      const up = c.clone();
      const e1 = new THREE.Vector3(0, 0, 1).cross(up);
      if (e1.lengthSq() < 1e-6) e1.set(1, 0, 0).cross(up);
      e1.normalize();
      const e2 = new THREE.Vector3().crossVectors(up, e1);
      const base = at(c, 0);
      const ringM = JUNGLE_MARKS.figWallCm / 100;
      // The door faces the slot the rules left open (pieces at 45 degree steps along the grid's i and j).
      const fi = dirOf(fg.face, fg.ci + 1, fg.cj).sub(c).normalize(), fj = dirOf(fg.face, fg.ci, fg.cj + 1).sub(c).normalize();
      const door = fg.door;
      const DIR8: [number, number][] = [[1, 0], [0.71, 0.71], [0, 1], [-0.71, 0.71], [-1, 0], [-0.71, -0.71], [0, -1], [0.71, -0.71]];
      const doorDir = fi.clone().multiplyScalar(DIR8[door][0]).addScaledVector(fj, DIR8[door][1]).normalize();
      const doorAng = Math.atan2(doorDir.dot(e2), doorDir.dot(e1));
      const fig = new Parts();
      const P = (ang: number, r: number, h: number): THREE.Vector3 => base.clone().addScaledVector(e1, Math.cos(ang) * r).addScaledVector(e2, Math.sin(ang) * r).addScaledVector(up, h);
      const STRANDS = 26, TOP = 21;
      for (let n = 0; n < STRANDS; n++) {
        const a0 = (n / STRANDS) * Math.PI * 2 + rnd() * 0.15;
        const spin = (rnd() - 0.5) * 1.1;
        const thick = 0.22 + rnd() * 0.22;
        const pts: THREE.Vector3[] = [], rad: number[] = [];
        // From a buttress out on the ground, up the cage (narrowing), into a limb spreading out under the crown.
        const flare = ringM + 1.6 + rnd() * 2.2;
        pts.push(P(a0, flare, -0.3)); rad.push(thick * 0.6);
        pts.push(P(a0, ringM + 0.6, 0.4)); rad.push(thick * 1.4);
        const S = 16;
        for (let k = 1; k <= S; k++) {
          const t = k / S, h = t * TOP;
          let ang = a0 + spin * t + 0.12 * Math.sin(t * 7 + n);
          // Round the door: strands near it bend aside below head height, leaving a gap ~2.5 m tall.
          let dd = Math.atan2(Math.sin(ang - doorAng), Math.cos(ang - doorAng));
          if (Math.abs(dd) < 0.55 && h < 3.4) { dd = Math.sign(dd || 1) * 0.55; ang = doorAng + dd; }
          const r = ringM - 1.6 * t + 0.25 * Math.sin(t * 11 + n * 2);
          pts.push(P(ang, r, h));
          rad.push(thick * (1.15 - 0.35 * t));
        }
        // The limb: out and up toward the crown.
        const la = a0 + spin + (rnd() - 0.5) * 0.6, lr = 5 + rnd() * 6;
        pts.push(P(la, ringM - 1.6 + lr * 0.5, TOP + 2.5 + rnd() * 2)); rad.push(thick * 0.6);
        pts.push(P(la, ringM - 1.6 + lr, TOP + 5 + rnd() * 3)); rad.push(thick * 0.3);
        fig.tube(pts, rad, up, 8);
      }
      // Cross-ties: roots grown across the cage (it reads as a net, not a fence).
      for (let n = 0; n < 34; n++) {
        const h = 3.8 + rnd() * (TOP - 6), a = rnd() * Math.PI * 2, span = 0.5 + rnd() * 0.7;
        const r = ringM - (1.6 * h) / TOP;
        const pts: THREE.Vector3[] = [], rad: number[] = [];
        for (let k = 0; k <= 6; k++) { const t = k / 6; pts.push(P(a + span * t, r + 0.1, h + (rnd() - 0.5) * 0.8 + t * (rnd() - 0.3) * 2)); rad.push(0.1 + 0.06 * Math.sin(Math.PI * t)); }
        fig.tube(pts, rad, up, 6);
      }
      const trunk = new THREE.Mesh(fig.geometry(), barkMat(figBark, [0.78, 0.76, 0.72], 0.6, 'fig-roots'));
      trunk.castShadow = true;
      trunk.receiveShadow = true;
      trunk.name = 'fig-roots';
      this.group.add(trunk);
      // The crown: leaf sprays over a broad, flat dome, each one of the four sprays on the sheet.
      const CARDS = 760;
      const quad = new THREE.PlaneGeometry(1, 1);
      const qd = new THREE.InstancedBufferAttribute(new Float32Array(CARDS * 2), 2);
      quad.setAttribute('iQuad', qd);
      const leaf = tex('figleaf.png');
      const lm = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.6, metalness: 0, alphaTest: 0.5 });
      const lu: N = uv().mul(0.5).add(attribute('iQuad', 'vec2'));
      const lt: N = texture(leaf, lu);
      lm.colorNode = lt.rgb.mul(vec3(0.78, 0.85, 0.7));
      lm.opacityNode = lt.a;
      lm.name = 'fig-leaves';
      const leaves = cutDepth(new THREE.InstancedMesh(quad, lm, CARDS), lt.a.greaterThan(0.5));
      const quat = new THREE.Quaternion(), sc = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);
      for (let n = 0; n < CARDS; n++) {
        // A flattened dome: wide and shallow, thicker in the middle, a few clumps hanging lower at the rim.
        // In a few big lumps (the crown is billows of leaves, not a smooth lid).
        const lump = Math.floor(rnd() * 9), la = lump * 0.7 + 0.4, lr = lump === 0 ? 0 : 6 + (lump % 3) * 3;
        const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * 6;
        const cx = Math.cos(la) * lr + Math.cos(a) * rr, cy = Math.sin(la) * lr + Math.sin(a) * rr;
        const d0 = Math.hypot(cx, cy);
        const h = TOP + 5 + (1 - Math.min(1, d0 / 16) ** 2) * 6 + Math.sqrt(Math.max(0, 36 - rr * rr)) * 0.55 * (rnd() * 2 - 0.6);
        const p0 = P(Math.atan2(cy, cx), d0, h);
        const p = p0;
        const n0 = p.clone().sub(base.clone().addScaledVector(up, TOP)).normalize().lerp(up, 0.4).normalize();
        quat.setFromUnitVectors(Z, n0);
        const tw = new THREE.Quaternion().setFromAxisAngle(n0, rnd() * Math.PI * 2);
        quat.premultiply(tw);
        const s = 2.6 + rnd() * 1.8;
        sc.set(s, s, s);
        this.m.compose(p, quat, sc);
        leaves.setMatrixAt(n, this.m);
        qd.setXY(n, rnd() < 0.5 ? 0 : 0.5, rnd() < 0.5 ? 0 : 0.5);
      }
      leaves.castShadow = true;
      leaves.receiveShadow = true;
      leaves.computeBoundingSphere();
      leaves.name = 'fig-leaves';
      this.group.add(leaves);
    }
    // ---- giant stinking flowers (one mesh)
    if (jungle.flowers.length) {
      const pos: number[] = [], nor: number[] = [], uvs: number[] = [], part: number[] = [], idx: number[] = [];
      const q = new THREE.Vector3();
      for (const fl of jungle.flowers) {
        const c = dirOf(fl.face, fl.ci, fl.cj);
        const up = c.clone();
        const e1 = new THREE.Vector3(0, 0, 1).cross(up);
        if (e1.lengthSq() < 1e-6) e1.set(1, 0, 0).cross(up);
        e1.normalize();
        const e2 = new THREE.Vector3().crossVectors(up, e1);
        const o = at(c, 0.02);
        const turn = rnd() * 6.28, size = 0.85 + rnd() * 0.3;
        const add = (fn: (u: number, v: number) => [number, number, number], U: number, V: number, kind: number): void => {
          const b = pos.length / 3;
          for (let a = 0; a <= V; a++)
            for (let s = 0; s <= U; s++) {
              const [x, y, z] = fn(s / U, a / V);
              q.copy(o).addScaledVector(e1, x * size).addScaledVector(e2, z * size).addScaledVector(up, y * size);
              pos.push(q.x, q.y, q.z);
              nor.push(up.x, up.y, up.z);
              uvs.push(s / U, a / V);
              part.push(kind);
            }
          for (let a = 0; a < V; a++)
            for (let s = 0; s < U; s++) {
              const i0 = b + a * (U + 1) + s;
              idx.push(i0, i0 + U + 1, i0 + 1, i0 + 1, i0 + U + 1, i0 + U + 2);
            }
        };
        // Five petals: broad, thick-rimmed ovals lying out from the middle, their tips curling up a little.
        for (let k = 0; k < 5; k++) {
          const ang = turn + (k / 5) * Math.PI * 2;
          add((u, v) => {
            const along = 0.45 + v * 1.05, across = (u - 0.5) * 1.15 * Math.sin(Math.PI * (0.15 + 0.85 * v));
            const x = Math.cos(ang) * along - Math.sin(ang) * across, z = Math.sin(ang) * along + Math.cos(ang) * across;
            return [x, 0.1 + 0.32 * v * v * v + 0.12 * (Math.abs(u - 0.5) * 2) ** 2, z];
          }, 8, 8, 0);
        }
        // The bowl: a thick rim round a dark hollow, with a spiked disc at its floor.
        add((u, v) => {
          const ang = u * Math.PI * 2, r = 0.62 - 0.1 * v + 0.04 * Math.sin(ang * 7) + (v > 0.75 ? 0.08 * (v - 0.75) * 4 : 0);
          return [Math.cos(ang) * r, 0.1 + 0.26 * Math.sin(v * Math.PI * 0.5), Math.sin(ang) * r];
        }, 20, 4, 1);
        add((u, v) => {
          const ang = u * Math.PI * 2, r = 0.56 - 0.08 * v;
          return [Math.cos(ang) * r, 0.36 - 0.2 * v, Math.sin(ang) * r];
        }, 20, 3, 2);
        add((u, v) => {
          const ang = u * Math.PI * 2, r = 0.46 * v;
          return [Math.cos(ang) * r, 0.18 + 0.05 * (v > 0.3 ? Math.sin(ang * 14) : 0), Math.sin(ang) * r];
        }, 28, 3, 2);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setAttribute('part', new THREE.Float32BufferAttribute(part, 1));
      g.setIndex(idx);
      g.computeVertexNormals();
      g.computeBoundingSphere();
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0, side: THREE.DoubleSide });
      const st: N = uv();
      // Warts: pale, uneven spots in a loose grid (not every cell has one), smaller toward the petal's base; dark veins
      // running out along the petal; a darker, thicker-looking rim.
      const cell: N = st.mul(vec2(8, 11));
      const fc: N = floor(cell);
      const jit: N = fract(sin(fc.x.mul(12.9898).add(fc.y.mul(78.233))).mul(43758.5));
      const jit2: N = fract(jit.mul(91.7));
      const rad: N = jit2.mul(0.12).add(0.1).mul(st.y.mul(0.6).add(0.5));
      const spot: N = smoothstep(rad, rad.mul(0.55), length(fract(cell).sub(0.5).add(jit.sub(0.5).mul(0.4)))).mul(smoothstep(0.25, 0.35, jit));
      const vein: N = smoothstep(0.75, 1.0, sin(st.x.mul(40).add(sin(st.y.mul(9)).mul(1.5))).abs()).mul(0.35);
      const rim: N = smoothstep(0.75, 0.98, st.x.sub(0.5).abs().mul(2).max(st.y));
      const mottle: N = fract(sin(st.x.mul(311.7).add(st.y.mul(127.1))).mul(43758.5)).mul(0.12).add(0.88);
      const flesh: N = mix(vec3(0.13, 0.02, 0.014), vec3(0.24, 0.045, 0.028), st.y).mul(mottle).mul(float(1).sub(vein)).mul(float(1).sub(rim.mul(0.45)));
      const pt: N = attribute('part', 'float');
      const petal: N = mix(flesh, vec3(0.5, 0.38, 0.28).mul(mottle), spot.mul(0.9));
      const bowl: N = mix(vec3(0.2, 0.04, 0.025), vec3(0.03, 0.006, 0.004), st.y.oneMinus().mul(0.6)).mul(mottle);
      m.colorNode = mix(mix(petal, bowl, smoothstep(0.5, 0.6, pt)), vec3(0.03, 0.008, 0.006), smoothstep(1.5, 1.6, pt));
      m.roughnessNode = mix(float(0.45), float(0.8), spot);
      m.name = 'stink-flower';
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = 'stink-flowers';
      this.group.add(mesh);
    }
    // ---- the Green Spires' falls
    const sp = jungle.spires;
    if (sp) {
      const mid = dirOf(sp.face, sp.ci, sp.cj);
      const pos: number[] = [], uvs: number[] = [], along: number[] = [], edgeX: number[] = [], idx: number[] = [];
      const ROWS = 18, COLS = 6;
      for (const p of sp.parts) {
        const pc = dirOf(sp.face, p.ci, p.cj);
        const up = pc.clone();
        const fwd = mid.clone().sub(pc);
        fwd.addScaledVector(up, -fwd.dot(up)).normalize();
        const side = new THREE.Vector3().crossVectors(up, fwd).normalize();
        const edgeM = p.rCells * CELL_M - 0.6;
        const top = p.topCm / 100 - 1.2;
        const lip = pc.clone().multiplyScalar(R + top).addScaledVector(fwd, edgeM);
        const footD = pc.clone().multiplyScalar(R).addScaledVector(fwd, edgeM + 3.4).normalize();
        const bottom = ground(footD.x, footD.y, footD.z);
        const foot = footD.clone().multiplyScalar(R + bottom);
        const b0 = pos.length / 3;
        const drop = top - bottom;
        for (let a = 0; a <= ROWS; a++) {
          const t = a / ROWS;
          // Out over the lip, then down the face, held off the rock.
          const c = lip.clone().lerp(foot, t).addScaledVector(fwd, Math.sin(t * Math.PI) * 0.9 + 0.5 * Math.min(1, t * 6));
          const cd = c.clone().normalize();
          const g = ground(cd.x, cd.y, cd.z);
          if (c.length() < R + g + 0.3 && t < 0.95) c.copy(cd.multiplyScalar(R + g + 0.3)).addScaledVector(fwd, 0.4);
          const w = 1.8 * (1 + 0.5 * t);
          for (let b = 0; b <= COLS; b++) {
            const x = b / COLS - 0.5;
            const q = c.clone().addScaledVector(side, x * w).addScaledVector(fwd, (0.25 - x * x) * 0.5 * t);
            pos.push(q.x, q.y, q.z);
            uvs.push((x + 0.5) * (w / 4), (t * drop) / 4);
            along.push(t);
            edgeX.push(b / COLS);
          }
        }
        for (let a = 0; a < ROWS; a++)
          for (let b = 0; b < COLS; b++) {
            const i0 = b0 + a * (COLS + 1) + b, i1 = i0 + 1, i2 = i0 + COLS + 1, i3 = i2 + 1;
            idx.push(i0, i2, i1, i1, i2, i3);
          }
        this.feet.push({ p: foot, up: footD, out: fwd });
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
      geo.setAttribute('edgeX', new THREE.Float32BufferAttribute(edgeX, 1));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      const map = tex('falls.jpg', false);
      const mat = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.35, metalness: 0 });
      const t: N = seaTime;
      const st: N = uv();
      const a1: N = texture(map, vec2(st.x, st.y.sub(t.mul(1.1)))).r;
      const a2: N = texture(map, vec2(st.x.mul(1.7).add(0.31), st.y.mul(1.3).sub(t.mul(1.9)))).r;
      const foam: N = a1.mul(0.6).add(a2.mul(0.55));
      const al: N = attribute('along', 'float');
      const ex: N = attribute('edgeX', 'float');
      const torn: N = smoothstep(0.0, 0.2, ex).mul(smoothstep(0.0, 0.2, float(1).sub(ex)));
      mat.colorNode = mix(vec3(0.16, 0.24, 0.22), vec3(0.86, 0.9, 0.88), foam.mul(smoothstep(0.05, 0.45, al).mul(0.75).add(0.25)).clamp(0, 1));
      mat.opacityNode = foam.mul(0.85).add(0.3).mul(torn.mul(0.85).add(foam.mul(0.15))).mul(smoothstep(0.0, 0.04, al)).clamp(0, 0.92);
      mat.name = 'spire-falls';
      const falls = new THREE.Mesh(geo, mat);
      falls.renderOrder = 3;
      falls.name = 'spire-falls';
      this.group.add(falls);
      // Spray where each lands.
      const n = this.feet.length * MIST;
      const quad = new THREE.PlaneGeometry(1, 1);
      const fade = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
      quad.setAttribute('iFade', fade);
      const pm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
      const dd: N = length(uv().sub(vec2(0.5)));
      const soft: N = smoothstep(0.5, 0.05, dd);
      pm.colorNode = vec3(0.78, 0.82, 0.82);
      pm.opacityNode = soft.mul(soft).mul(attribute('iFade', 'float'));
      pm.name = 'spire-spray';
      const mesh = new THREE.InstancedMesh(quad, pm, n);
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      mesh.name = 'spire-spray';
      this.puffs = mesh;
      this.fade = fade;
      this.group.add(mesh);
    }
  }

  /** Each frame: spray puffs at the foot of each fall, billboarded to the camera. */
  update(now: number, camera: THREE.Camera): void {
    const mesh = this.puffs, fade = this.fade;
    if (!mesh || !fade) return;
    const F = fade.array as Float32Array;
    const t1 = new THREE.Vector3(), t2 = new THREE.Vector3();
    let n = 0;
    for (let k = 0; k < this.feet.length; k++) {
      const f = this.feet[k];
      t2.crossVectors(f.up, f.out).normalize();
      t1.copy(f.out);
      for (let i = 0; i < MIST; i++, n++) {
        const h1 = hash(k * 31 + i * 7.7), h2 = hash(k * 13 + i * 3.3), h3 = hash(k * 7 + i * 5.1);
        const a = (now + h1 * MIST_LIFE) % MIST_LIFE;
        const ang = h2 * Math.PI * 2, rr = Math.sqrt(h3) * 1.6;
        this.v.copy(f.p).addScaledVector(t1, Math.cos(ang) * rr + a * 0.8).addScaledVector(t2, Math.sin(ang) * rr).addScaledVector(f.up, 0.3 + a * 0.6);
        const size = 1.2 + a * 0.9;
        F[n] = Math.min(1, a * 2) * (1 - a / MIST_LIFE) * 0.16;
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
