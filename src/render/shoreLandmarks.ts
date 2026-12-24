import * as THREE from 'three/webgpu';
import { KeptTextureLoader } from './keptTexture';
import { abs, attribute, cameraPosition, clamp, cross, float, mix, mx_noise_float, mx_worley_noise_float, normalize, normalWorld, positionGeometry, positionWorld, sin, cos, smoothstep, texture, transformNormalToView, triplanarTexture, uv, varying, vec3 } from 'three/tsl';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { cubeToDir, R, valueNoise } from './terrainMath';
import { boneMaterial, lump, tube } from './beastBones';
import { seaTime } from './sea';
import { LEVIATHAN, type ShoreMark, type ShoreMarks } from '../sim/shoreMarks';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
type V = THREE.Vector3;
type Ground = (x: number, y: number, z: number) => number;

/** Fish in a coral garden, and how far from the middle it reaches (m). */
const FISH = 26;
const GARDEN_M = 6.5;

/**
 * Step 99: Saltshore's landmarks drawn (render only; the rules place them: src/sim/shoreMarks.ts, and their obstacles
 * src/sim/boulders.ts KIND_RIB / KIND_SKULL / KIND_SHELL / KIND_POOL). The Long Bar itself is ground, sea and palms.
 *  - Leviathan's Rest: a sea beast's skeleton some forty metres long: a spine carried high on nine pairs of ribs, a
 *    toothed skull at one end, the tail sinking into the sand at the other, the bones of its flippers lying beside it.
 *  - Great Shells: a real shell's coil (a tube winding up and in on itself), big enough to walk into, sunk in the sand.
 *  - Tide pools: a low rock with clear pools in it, starfish, anemones and urchins inside.
 *  - Coral gardens: knolls of old reef on the bed of the shallows, crowded with staghorn, brain coral, tube sponges and sea
 *    fans, small fish among them.
 * Static meshes built once; only the fish move (in the vertex shader).
 */
export class ShoreLandmarksView {
  readonly group = new THREE.Group();

  constructor(marks: ShoreMarks | null, private readonly ground: Ground) {
    this.group.name = 'shore-landmarks';
    if (!marks) return;
    if (marks.rest) this.leviathan(marks.rest);
    if (marks.shells.length) this.shells(marks.shells);
    if (marks.pools.length) this.pools(marks.pools);
    if (marks.corals.length) this.corals(marks.corals);
  }

  private add(g: THREE.BufferGeometry, m: THREE.Material, name: string, shadow = true): THREE.Mesh {
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, m);
    mesh.name = name;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  private crowd(g: THREE.BufferGeometry, m: THREE.Material, list: { x: THREE.Matrix4; tint: THREE.Color }[], name: string, shadow = false): void {
    if (!list.length) return;
    g.setAttribute('iTint', new THREE.InstancedBufferAttribute(Float32Array.from(list.flatMap((l) => l.tint.toArray())), 3));
    const mesh = new THREE.InstancedMesh(g, m, list.length);
    list.forEach((l, n) => mesh.setMatrixAt(n, l.x));
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    mesh.name = name;
    this.group.add(mesh);
  }

  private leviathan(m: ShoreMark): void {
    const f = new Frame(m, this.ground);
    const L = LEVIATHAN, parts: THREE.BufferGeometry[] = [];
    const n = L.ribs.length, first = L.ribs[0], last = L.ribs[n - 1];
    const tailEnd = -1720, neckEnd = 1130;
    /** How high the spine runs (m) along it: up on the ribs, down into the sand behind, down to the skull before. */
    const spine = (a: number): number => {
      const tall = (x: number): number => { const t = Math.max(0, Math.min(n - 1.001, (x - first) / ((last - first) / (n - 1)))), k = Math.floor(t); return (L.tallCm[k] + (L.tallCm[Math.min(n - 1, k + 1)] - L.tallCm[k]) * (t - k)) / 100; };
      if (a < first) { const t = (a - first) / (tailEnd - first); return tall(first) * (1 - t) ** 1.7 - 0.25 * t; }
      if (a > last) { const t = (a - last) / (neckEnd - last); return tall(last) + (1.5 - tall(last)) * t * t * (3 - 2 * t); }
      return tall(a);
    };
    const side = (a: number): number => 14 * Math.sin(a * 0.0032 + 0.8);
    // The spine: thick drums of bone, one against the next, each with its fin above and a wing to each side.
    const step = 34;
    for (let a = tailEnd, k = 0; a < neckEnd; a += step, k++) {
      const big = Math.min(1, 0.3 + 0.7 * smooth(tailEnd, first, a)) * (a > last ? 1 - 0.25 * smooth(last, neckEnd, a) : 1);
      const at = f.at(a, side(a), spine(a)), ahead = f.at(a + step, side(a + step), spine(a + step)).sub(at);
      const long = ahead.length();
      const drum = lump(new THREE.Vector3(), 0.36 * big, 0.36 * big, long * 0.56, k * 3.1, 0.16);
      parts.push(place(drum, at, ahead, f.up));
      if (a > tailEnd + 200) {
        const h = (0.55 + 0.5 * Math.exp(-(((a - 200) / 520) ** 2))) * big;
        const fin = lump(new THREE.Vector3(0, 0.3 * big + h * 0.42, -0.1 - h * 0.12), 0.075 * big, h * 0.62, 0.15 * big, k * 1.7, 0.16);
        parts.push(place(fin, at, ahead, f.up));
        for (const s of [-1, 1]) parts.push(place(lump(new THREE.Vector3(s * 0.52 * big, 0.02, 0), 0.34 * big, 0.07 * big, 0.12 * big, k + s, 0.15), at, ahead, f.up));
      }
    }
    // The ribs: out from the spine, down and in again to the sand. One on each side is snapped off part way down, its
    // foot still standing.
    for (let k = 0; k < n; k++)
      for (const s of [-1, 1]) {
        const a = L.ribs[k], F = L.feet[k], T = L.tallCm[k] / 100, sway = (hashU(k, s) - 0.5) * 40 - 26;
        const P = (x: number, b: number, h: number): V => f.at(x, side(a) * (1 - b) + s * F * b, h);
        const pts = [P(a, 0.03, T - 0.05), P(a - 6, 0.42, T * 1.0), P(a - 12, 0.86, T * 0.86), P(a - 10, 1.14, T * 0.56), P(a - 4, 1.16, T * 0.25), P(a, 1, -0.55)];
        const thick = 0.29 * (0.75 + 0.25 * Math.sin(((k + 0.5) / n) * Math.PI));
        for (let q = 1; q < 5; q++) pts[q].addScaledVector(f.x, (sway / 85) * Math.sin((q / 5) * Math.PI));
        const broken = (k === 2 && s === 1) || (k === 7 && s === -1);
        if (!broken) parts.push(tube(pts, thick, thick * 0.62, 34, 9));
        else {
          const c = new THREE.CatmullRomCurve3(pts);
          const cut = (t0: number, t1: number): V[] => Array.from({ length: 5 }, (_, q) => c.getPoint(t0 + ((t1 - t0) * q) / 4));
          parts.push(tube(cut(0, 0.34), thick, thick * 0.8, 16, 9), tube(cut(0.66, 1), thick * 0.72, thick * 0.62, 16, 9));
          // The piece that fell, lying on the sand.
          const b = s * (F + 190), lie = (x: number, y: number, h: number): V => f.at(a + x, b + y, h);
          parts.push(tube([lie(-120, 30, 0.06), lie(-40, -12, 0.12), lie(50, -10, 0.12), lie(130, 34, 0.05)], thick * 0.8, thick * 0.7, 18, 9));
        }
      }
    this.skull(f, parts);
    // Its fore flippers: a stout arm bone and long fingers of small bones, fanned out flat on the sand.
    for (const s of [-1, 1]) {
      const a0 = 470, b0 = s * 430;
      parts.push(tube([f.at(a0 + 60, b0 - s * 70, 0.12), f.at(a0, b0, 0.2), f.at(a0 - 40, b0 + s * 50, 0.12)], 0.3, 0.24, 12, 9));
      for (let q = 0; q < 5; q++) {
        const ang = -0.75 + q * 0.27, bones = 6 - Math.abs(q - 2);
        for (let z = 0; z < bones; z++) {
          const d = 95 + z * 50, w = 1 - z * 0.12;
          const x = a0 - 40 - Math.sin(ang + 0.55 + z * 0.05) * d, y = b0 + s * (50 + Math.cos(ang + 0.55 + z * 0.05) * d * 0.9);
          const p = f.at(x, y, 0.06), dir = f.at(x - Math.sin(ang + 0.55) * 20, y + s * Math.cos(ang + 0.55) * 18, 0.06).sub(p);
          parts.push(place(lump(new THREE.Vector3(), 0.13 * w, 0.09 * w, 0.25 * w, q * 7 + z, 0.14), p, dir, f.up));
        }
      }
    }
    const flat = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
    for (const p of parts) p.dispose();
    const g = mergeVertices(flat, 1e-3);
    g.computeVertexNormals();
    const mat = boneMaterial();
    // Bleached whiter than the meadow's bones, cracked by the sun; stained by the sand at its foot.
    const p: N = positionWorld;
    const crack: N = smoothstep(0.05, 0.0, abs(mx_noise_float(p.mul(2.1)))).mul(0.45);
    const stain: N = smoothstep(-0.05, 0.45, mx_noise_float(p.mul(0.7))).mul(mx_noise_float(p.mul(4.3)).mul(0.5).add(0.7));
    const foot: N = smoothstep(0.7, 0.0, varying(attribute('lift', 'float')).add(mx_noise_float(p.mul(1.3)).mul(0.3)));
    mat.colorNode = mix(mix((mat.colorNode as N).mul(vec3(1.02, 0.99, 0.92)), (mat.colorNode as N).mul(vec3(0.62, 0.52, 0.38)), stain.mul(0.6)).mul(float(1).sub(crack)), vec3(0.4, 0.3, 0.19), foot.mul(0.55));
    mat.name = 'leviathan';
    const pos = g.attributes.position as THREE.BufferAttribute, lift = new Float32Array(pos.count), v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i); const r = v.length(); v.divideScalar(r); lift[i] = r - R - this.ground(v.x, v.y, v.z); }
    g.setAttribute('lift', new THREE.BufferAttribute(lift, 1));
    this.add(g, mat, 'leviathan');
  }

  /** The skull: long-snouted, on its chin in the sand, jaws a little apart, a row of cone teeth, deep eye sockets. */
  private skull(f: Frame, parts: THREE.BufferGeometry[]): void {
    const [a0, b0] = LEVIATHAN.skullAt;
    const V = (x: number, y: number, z: number): V => new THREE.Vector3(x, y, z);
    // In its own metres: +x to the snout, y up, then set down on the sand.
    const own: THREE.BufferGeometry[] = [];
    const wide = (x: number): number => 0.95 * (1 - 0.72 * smooth(-0.2, 3.6, x)) * (0.72 + 0.28 * smooth(-2.0, -0.6, x));
    const top = (x: number): number => 1.05 + 0.75 * Math.exp(-(((x + 0.6) / 1.0) ** 2)) - 0.42 * smooth(0.4, 3.9, x);
    own.push(sheet(40, 30, (u, w) => {
      // A closed loft from the back of the head to the tip of the snout.
      const x = -2.0 + 5.9 * u, ph = w * Math.PI * 2, c = Math.cos(ph), s = Math.sin(ph);
      const cap = Math.min(1, Math.sqrt(Math.max(0, 1 - ((u - 0.5) * 2) ** 8)));
      const hw = wide(x), mid = 0.78, hh = s > 0 ? top(x) - mid : 0.26;
      // The eye sockets, and the long openings in the cheek behind them, pressed deep into the bone.
      const eye = Math.exp(-(((x + 0.05) / 0.42) ** 2) - ((s - 0.42) / 0.36) ** 2), gap = Math.exp(-(((x + 1.25) / 0.45) ** 2) - ((s - 0.5) / 0.3) ** 2);
      const nose = Math.exp(-(((x - 2.5) / 0.4) ** 2) - ((s - 0.75) / 0.22) ** 2);
      const k = cap * (1 - 0.62 * eye - 0.5 * gap - 0.35 * nose + 0.05 * valueNoise(x * 2, c * 2, s * 2));
      const ridge = 0.12 * Math.exp(-((Math.abs(c) - 0.62) ** 2) / 0.02) * (s > 0 ? 1 : 0) * (1 - smooth(1.2, 3.2, x));
      return V(x, mid + Math.sign(s) * Math.abs(s) ** 0.8 * hh * k + ridge, Math.sign(c) * Math.abs(c) ** 0.75 * hw * k);
    }));
    for (const s of [-1, 1]) {
      // Brow, cheek bone and the hinge of the jaw.
      own.push(tube([V(-0.75, 1.5, s * 0.62), V(-0.1, 1.55, s * 0.84), V(0.55, 1.3, s * 0.74)], 0.16, 0.1, 12, 8));
      own.push(tube([V(-1.75, 0.95, s * 0.62), V(-1.0, 0.72, s * 1.12), V(0.0, 0.66, s * 1.02), V(0.9, 0.72, s * 0.72)], 0.17, 0.12, 16, 8));
      // The lower jaw, dropped open on the sand.
      own.push(tube([V(-1.85, 0.62, s * 0.98), V(-1.2, 0.2, s * 1.1), V(0.6, 0.0, s * 0.78), V(2.4, 0.02, s * 0.42), V(3.55, 0.1, s * 0.1)], 0.24, 0.15, 26, 9));
      for (let q = 0; q < 13; q++) {
        const x = 0.35 + q * 0.265, h = (0.3 + 0.1 * Math.sin(q * 2.1)) * (1 - q * 0.02), z = s * wide(x) * 0.93;
        if (hashU(q, s) < 0.14) continue;
        own.push(tube([V(x, 0.68, z), V(x + 0.02, 0.68 - h * 0.5, z * 1.03), V(x - 0.06, 0.68 - h, z * 1.0)], 0.075, 0.012, 6, 6));
        if (q % 2 === 0 && x < 3.2) own.push(tube([V(x + 0.13, 0.08, z * 0.95), V(x + 0.14, 0.28, z), V(x + 0.09, 0.4, z)], 0.065, 0.012, 6, 6));
      }
    }
    const o = f.at(a0, b0, 0), fwd = f.at(a0 + 60, b0 + 6, 0).sub(o);
    for (const g of own) parts.push(place(turnX(g), o, fwd, f.up));
  }

  private shells(list: readonly ShoreMark[]): void {
    const parts: THREE.BufferGeometry[] = [];
    list.forEach((m, k) => parts.push(shellGeometry(new Frame(m, this.ground), k * 5.3 + 1)));
    const g = mergeGeometries(parts);
    for (const p of parts) p.dispose();
    const map = load('greatshell.jpg');
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    const mat = new THREE.MeshStandardNodeMaterial({ metalness: 0, side: THREE.DoubleSide });
    const inner: N = varying(attribute('inner', 'float')), deep: N = varying(attribute('deep', 'float')), lift: N = varying(attribute('lift', 'float'));
    const c: N = texture(map, uv()).rgb;
    const p: N = positionWorld;
    // Outside: the photographed shell, bleached in patches, darkened in the seams, sand-stained and green low down.
    const bleach: N = smoothstep(0.05, 0.5, mx_noise_float(p.mul(0.45)));
    const out: N = mix(c.mul(0.8), c.mul(0.45).add(vec3(0.36, 0.33, 0.28)), bleach.mul(0.45)).mul(attribute('shade', 'float'));
    const damp: N = smoothstep(1.1, 0.0, lift.add(mx_noise_float(p.mul(1.1)).mul(0.5)));
    const outer: N = mix(out, out.mul(vec3(0.62, 0.6, 0.42)), damp.mul(0.75));
    // Inside: smooth mother-of-pearl, cream turning rose, going dark as it winds in.
    const pearl: N = mix(vec3(0.95, 0.6, 0.45), vec3(0.95, 0.8, 0.64), mx_noise_float(p.mul(0.9)).mul(0.5).add(0.5)).mul(c.g.mul(0.35).add(0.75));
    const within: N = pearl.mul(mix(vec3(1), vec3(0.12, 0.06, 0.045), smoothstep(0.25, 1.0, deep)));
    mat.colorNode = mix(outer, within, inner);
    mat.roughnessNode = mix(float(0.72), float(0.32), inner);
    mat.name = 'great-shell';
    this.add(g, mat, 'great-shells');
  }

  private pools(list: readonly ShoreMark[]): void {
    const rock: THREE.BufferGeometry[] = [], water: THREE.BufferGeometry[] = [];
    type Thing = { x: THREE.Matrix4; tint: THREE.Color };
    const stars: Thing[] = [], flowers: Thing[] = [], urchins: Thing[] = [];
    const rnd = mulberry(0x71de);
    const starTints = [0xc8541c, 0x8a2f5e, 0xb8321e, 0xd98a34, 0x5a3a7a], flowerTints = [0x5f8f3a, 0xb8566a, 0x3f8f7a, 0xc98a4a];
    for (const m of list) {
      const f = new Frame(m, this.ground), seed = rnd() * 90;
      let g0 = -1e9;
      for (let a = 0; a < 24; a++) for (const d of [0.5, 1.1, 1.7]) { const p = f.flat(Math.cos(a) * d, Math.sin(a) * d); g0 = Math.max(g0, f.groundAt(p)); }
      // The basins: one large, two or three small, clear of each other.
      const basins: { x: number; z: number; r: number }[] = [{ x: (rnd() - 0.5) * 0.7, z: (rnd() - 0.5) * 0.7, r: 0.8 + rnd() * 0.25 }];
      for (let t = 0; t < 60 && basins.length < 7; t++) {
        const an = rnd() * 6.283, d = 0.9 + rnd() * 1.3, r = 0.32 + rnd() * 0.3, x = Math.cos(an) * d, z = Math.sin(an) * d;
        if (d + r < 2.35 && basins.every((b) => Math.hypot(b.x - x, b.z - z) > b.r + r + 0.14)) basins.push({ x, z, r });
      }
      const RIM = 0.36, WATER = 0.29;
      const basin = (x: number, z: number): number => {
        // 0 outside every basin .. 1 on a basin's floor, on a ragged edge.
        let t = 0;
        for (const b of basins) { const d = Math.hypot(x - b.x, z - b.z) / b.r + 0.24 * valueNoise(x * 2.2 + seed, z * 2.2, b.r * 9) + 0.1 * valueNoise(x * 6, z * 6 + seed, 2); t = Math.max(t, 1 - smooth(0.7, 1.04, d)); }
        return t;
      };
      const height = (x: number, z: number): number => {
        const rough = 0.2 * valueNoise(x * 0.9 + seed, z * 0.9, 1.3) + 0.2 * (0.5 - Math.abs(valueNoise(x * 1.9, z * 1.9 + seed, 5.1))) + 0.13 * (0.4 - Math.abs(valueNoise(x * 4.6 + seed, z * 4.6, 8.3))) + 0.05 * valueNoise(x * 11, z * 11, seed);
        const t = basin(x, z);
        return Math.max(t > 0.02 ? 0 : -1, RIM + rough * (1 - 0.6 * t)) * (1 - t) + 0.03 * t + 0.03 * valueNoise(x * 9, z * 9, 2) * t;
      };
      const put = (x: number, z: number): V => {
        const p = f.flat(x, z), gr = f.groundAt(p);
        const d = Math.hypot(x, z) / (3.45 + 0.5 * valueNoise(x * 0.55, z * 0.55 + seed, 0.5) + 0.25 * valueNoise(x * 2.1 + seed, z * 2.1, 3));
        // (Down to the sand in worn ledges, not a wall.)
        const fall = 1 - smooth(0.64, 1.02, d + 0.05 * valueNoise(x * 3.7, z * 3.7, seed)), stepped = (Math.floor(fall * 3) + smooth(0.35, 0.9, fall * 3 - Math.floor(fall * 3))) / 3;
        const e = 0.35 * fall + 0.65 * stepped;
        return p.multiplyScalar(R + (gr - 0.25) * (1 - e) + (g0 + height(x, z)) * e);
      };
      const wetAt: number[] = [];
      const g = sheet(64, 120, (u, w) => {
        const d = 4.1 * u ** 0.85, an = w * Math.PI * 2, x = Math.cos(an) * d, z = Math.sin(an) * d;
        return put(x, z);
      }, false, (u, w) => { const d = 4.1 * u ** 0.85, an = w * Math.PI * 2; wetAt.push(basin(Math.cos(an) * d, Math.sin(an) * d)); });
      g.setAttribute('wet', new THREE.Float32BufferAttribute(wetAt, 1));
      rock.push(g);
      for (const b of basins) {
        water.push(sheet(3, 26, (u, w) => { const an = w * Math.PI * 2, d = u * b.r * 1.04; return f.flat(b.x + Math.cos(an) * d, b.z + Math.sin(an) * d).multiplyScalar(R + g0 + WATER); }));
        // What lives in it.
        const set = (out: Thing[], tints: number[], size: number, lean: number, reach: number): void => {
          let x = b.x, z = b.z;
          // (Under the water, not up on the rim.)
          for (let t = 0; t < 8; t++) {
            const an = rnd() * 6.283, d = Math.sqrt(rnd()) * b.r * reach, x1 = b.x + Math.cos(an) * d, z1 = b.z + Math.sin(an) * d;
            if (basin(x1, z1) > 0.6) { x = x1; z = z1; break; }
          }
          const p = put(x, z), q = put(x + 0.07, z).sub(p), w = put(x, z + 0.07).sub(p);
          const nn = q.cross(w).normalize();
          if (nn.dot(f.up) < 0) nn.negate();
          out.push({ x: stand(p, nn.lerp(f.up, lean).normalize(), size, rnd() * 6.283), tint: new THREE.Color(tints[Math.floor(rnd() * tints.length)]).multiplyScalar(0.8 + rnd() * 0.4) });
        };
        const k = b.r * 3.4;
        for (let q = 0; q < Math.round(k * 1.0); q++) set(stars, starTints, 0.2 + rnd() * 0.14, 0, 0.7);
        for (let q = 0; q < Math.round(k * 2.6); q++) set(flowers, flowerTints, 0.12 + rnd() * 0.12, 0.3, 0.9);
        for (let q = 0; q < Math.round(k * 0.5); q++) set(urchins, [0x24122c, 0x3a1830], 0.07 + rnd() * 0.04, 0.4, 0.7);
      }
      // A few starfish left high and dry on the rock.
      for (let q = 0; q < 3; q++) {
        const an = rnd() * 6.283, x = Math.cos(an) * 2.1, z = Math.sin(an) * 2.1;
        if (basin(x, z) > 0.05) continue;
        const p = put(x, z), nn = put(x + 0.1, z).sub(p).cross(put(x, z + 0.1).sub(p)).normalize();
        if (nn.dot(f.up) < 0) nn.negate();
        // (Pressed into the rock, whose mesh is a little smoother than the rule it follows.)
        stars.push({ x: stand(p.addScaledVector(f.up, -0.035), nn.lerp(f.up, 0.4).normalize(), 0.2 + rnd() * 0.1, rnd() * 6), tint: new THREE.Color(starTints[Math.floor(rnd() * 5)]) });
      }
    }
    const rg = mergeGeometries(rock);
    const rm = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
    const map = load('shorerock.jpg');
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    const wet: N = varying(attribute('wet', 'float'));
    const p: N = positionWorld;
    const stone: N = triplanarTexture(texture(map), null, null, float(1 / 2.2), positionWorld, normalWorld).rgb;
    const weed: N = smoothstep(0.1, 0.35, mx_noise_float(p.mul(2.3))).mul(smoothstep(0.0, 0.25, wet)).mul(float(1).sub(smoothstep(0.55, 0.9, wet)));
    // Dry cream rock; darker where it is wet; pink coral crust and green weed round and in the pools.
    const crust: N = smoothstep(0.0, 0.3, mx_noise_float(p.mul(3.4).add(7)));
    const inPool: N = mix(stone.mul(vec3(0.5, 0.56, 0.5)), vec3(0.42, 0.2, 0.24).mul(stone.g.add(0.5)), crust.mul(0.55));
    rm.colorNode = mix(mix(stone.mul(mix(vec3(0.42, 0.38, 0.3), vec3(0.8, 0.75, 0.65), smoothstep(-0.3, 0.35, mx_noise_float(p.mul(1.3))))), inPool, smoothstep(0.02, 0.35, wet)), vec3(0.09, 0.14, 0.03), weed.mul(0.75));
    rm.roughnessNode = mix(float(0.9), float(0.45), smoothstep(0.0, 0.3, wet));
    rm.name = 'tide-pool-rock';
    this.add(rg, rm, 'tide-pool-rock');
    const wm = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.05, metalness: 0 });
    wm.colorNode = vec3(0.012, 0.075, 0.08);
    const face: N = normalWorld.dot(positionWorld.sub(cameraPosition).normalize()).abs();
    wm.opacityNode = mix(float(0.6), float(0.22), smoothstep(0.1, 0.7, face));
    wm.name = 'tide-pool-water';
    const wmesh = this.add(mergeGeometries(water), wm, 'tide-pool-water', false);
    wmesh.renderOrder = 6;
    this.crowd(starGeometry(), creature(0.6, 26), stars, 'starfish');
    this.crowd(anemoneGeometry(), creature(0.45, 0), flowers, 'anemones');
    this.crowd(urchinGeometry(), creature(0.4, 0), urchins, 'urchins');
  }

  private corals(list: readonly ShoreMark[]): void {
    type Thing = { x: THREE.Matrix4; tint: THREE.Color };
    // (Each garden its own meshes, so one out of view costs nothing.)
    const gardens: Record<'stag' | 'brain' | 'sponge' | 'fan', Thing[]>[] = [];
    const fishAt: number[] = [], fishTint: number[] = [], fishO: number[] = [], fishX: number[] = [], fishU: number[] = [];
    const reef: THREE.BufferGeometry[] = [];
    const rnd = mulberry(0xc02a1);
    for (const m of list) {
      const f = new Frame(m, this.ground);
      const taken: { x: number; z: number; r: number }[] = [];
      const stag: Thing[] = [], brain: Thing[] = [], sponge: Thing[] = [], fan: Thing[] = [];
      gardens.push({ stag, brain, sponge, fan });
      const c0 = f.flat(0, 0), floor0 = f.groundAt(c0);
      // Knolls of old reef: a big one near the middle, lesser ones round it.
      const knolls: { x: number; z: number; r: number; h: number }[] = [];
      for (let t = 0; t < 80 && knolls.length < 8; t++) {
        const an = rnd() * 6.283, d = knolls.length ? 1.6 + rnd() * (GARDEN_M - 2.2) : rnd() * 0.8, r = knolls.length ? 0.55 + rnd() * 0.85 : 1.5 + rnd() * 0.5;
        const x = Math.cos(an) * d, z = Math.sin(an) * d, deep = -f.groundAt(f.flat(x, z));
        if (deep < 0.5 || knolls.some((k) => Math.hypot(k.x - x, k.z - z) < (k.r + r) * 0.85)) continue;
        knolls.push({ x, z, r, h: Math.min(deep * 0.3, r * 0.5) });
      }
      const seed = rnd() * 90;
      /** The bed: the sand, or the reef standing on it. */
      const bed = (x: number, z: number): number => {
        let h = -0.12;
        for (const k of knolls) {
          const d = Math.hypot(x - k.x, z - k.z) / (k.r * (1 + 0.3 * valueNoise(x * 1.7 + seed, z * 1.7, k.r)));
          if (d < 1) h = Math.max(h, k.h * (1 - d ** 3) + 0.14 * valueNoise(x * 3.2, z * 3.2, seed) + 0.07 * valueNoise(x * 8, z * 8, seed) - 0.02);
        }
        return h;
      };
      for (const k of knolls)
        reef.push(sheet(16, 40, (u, w) => {
          const an = w * Math.PI * 2, d = u * k.r * 1.34, x = k.x + Math.cos(an) * d, z = k.z + Math.sin(an) * d, p = f.flat(x, z);
          return p.multiplyScalar(R + f.groundAt(p) + bed(x, z));
        }));
      for (let t = 0; t < 3000 && taken.length < 200; t++) {
        // Most stand crowded on and round the knolls, a few out on the sand.
        const an = rnd() * 6.283, k = rnd() < 0.9 && knolls.length ? knolls[Math.floor(rnd() ** 1.5 * knolls.length)] : null;
        const d = k ? k.r * 1.2 * rnd() ** 0.6 : GARDEN_M * Math.sqrt(rnd()), x = (k?.x ?? 0) + Math.cos(an) * d, z = (k?.z ?? 0) + Math.sin(an) * d;
        const p = f.flat(x, z), g = f.groundAt(p) + Math.max(0, bed(x, z));
        // It must stay under the lowest wave.
        const room = -g - 0.13;
        if (room < 0.16) continue;
        const kind = rnd(), size = Math.min(room, (kind < 0.36 ? 0.85 : kind < 0.58 ? 0.62 : kind < 0.8 ? 0.8 : 1.0) * (0.35 + 0.75 * rnd()));
        const r = size * (kind < 0.36 ? 0.55 : kind < 0.58 ? 0.75 : 0.4);
        if (taken.some((o) => Math.hypot(o.x - x, o.z - z) < (o.r + r) * 0.52)) continue;
        taken.push({ x, z, r });
        const up = f.up.clone().addScaledVector(f.x, (rnd() - 0.5) * 0.24).addScaledVector(f.z, (rnd() - 0.5) * 0.24).normalize();
        const at = p.clone().multiplyScalar(R + g - 0.05 * size);
        const add = (out: Thing[], tints: number[]): void => { out.push({ x: stand(at, up, size, rnd() * 6.283), tint: new THREE.Color(tints[Math.floor(rnd() * tints.length)]).multiplyScalar(0.36 + rnd() * 0.26) }); };
        if (kind < 0.36) add(stag, [0xc87820, 0xb8507e, 0x5c6cb8, 0xc89a30, 0x8a9a3a]);
        else if (kind < 0.58) add(brain, [0xffffff, 0xffd8b0, 0xd8ffe0]);
        else if (kind < 0.8) add(sponge, [0xf08020, 0xf0b850, 0xc85a90]);
        else add(fan, [0xffffff, 0xffd0a0, 0xe8a0ff]);
      }
      for (let q = 0; q < FISH; q++) {
        // Each fish: its garden's middle (its instance matrix), its own ring, height and pace (iSwim).
        const y = Math.min(-0.22, floor0 + 0.35 + rnd() * Math.max(0.05, -floor0 - 0.55));
        fishO.push(...c0.clone().multiplyScalar(R + y).toArray());
        fishX.push(...f.x.toArray());
        fishU.push(...f.up.toArray());
        const school = q % 3;
        fishAt.push(1.2 + school * 1.3 + rnd() * 1.1, school * 2.1 + rnd() * 1.0, (school === 1 ? -1 : 1) * (0.16 + rnd() * 0.03), 0.8 + rnd() * 0.5);
        const c = new THREE.Color([0xf2b01c, 0x2f7fd0, 0xe8eef0][school]);
        fishTint.push(c.r, c.g, c.b);
      }
    }
    const own: N = varying(attribute('iTint', 'vec3')), shade: N = varying(attribute('shade', 'float')), p: N = positionWorld;
    const polyps: N = mx_worley_noise_float(p.mul(26)).mul(0.7).add(0.55);
    const make = (name: string, colour: N, rough = 0.8): THREE.MeshStandardNodeMaterial => {
      const m = new THREE.MeshStandardNodeMaterial({ roughness: rough, metalness: 0, side: THREE.DoubleSide });
      m.colorNode = sunk(colour);
      m.name = name;
      return m;
    };
    // Staghorn: knobbly branches, pale growing tips.
    const bt = load('braincoral.jpg');
    bt.wrapS = bt.wrapT = THREE.MirroredRepeatWrapping;
    const ft: N = texture(load('seafan.png'), uv());
    const fm = make('sea-fan', ft.rgb.mul(own));
    // (Lit from above on both sides, or a fan seen from behind turns black.)
    fm.normalNode = transformNormalToView(normalize(positionWorld));
    fm.opacityNode = ft.a;
    fm.alphaTest = 0.42;
    if (reef.length) {
      const rt = load('shorerock.jpg');
      rt.wrapS = rt.wrapT = THREE.RepeatWrapping;
      const old: N = triplanarTexture(texture(rt), null, null, float(1 / 1.5), positionWorld, normalWorld).rgb;
      // Old reef, crusted over in purple, olive and rust.
      const coat: N = mix(mix(vec3(0.3, 0.13, 0.2), vec3(0.26, 0.25, 0.08), smoothstep(-0.1, 0.15, mx_noise_float(p.mul(2.7)))), vec3(0.42, 0.18, 0.06), smoothstep(0.2, 0.35, mx_noise_float(p.mul(4.1).add(9))));
      this.add(mergeGeometries(reef), make('reef-rock', mix(old.mul(vec3(0.4, 0.36, 0.3)), coat.mul(old.g.add(0.4)), smoothstep(-0.25, 0.2, mx_noise_float(p.mul(1.9).add(3))).mul(0.8)), 0.95), 'reef-rock', false);
    }
    const kinds = [
      ['stag', 'staghorn', staghornGeometry(), make('staghorn', mix(own.mul(polyps), vec3(0.86, 0.82, 0.72), smoothstep(0.72, 1.0, shade).mul(0.85)))],
      ['brain', 'brain-coral', brainGeometry(), make('brain-coral', texture(bt, uv()).rgb.mul(own).mul(shade.mul(0.7).add(0.45)))],
      ['sponge', 'tube-sponge', spongeGeometry(), make('tube-sponge', mix(own.mul(polyps), vec3(0.8, 0.66, 0.46), smoothstep(0.75, 1.0, shade).mul(0.7)).mul(smoothstep(0.0, 0.25, shade).mul(0.85).add(0.15)))],
      ['fan', 'sea-fan', fanGeometry(), fm],
    ] as const;
    for (const garden of gardens) for (const [key, name, g, m] of kinds) this.crowd(g.clone(), m, garden[key], name);

    // The fish: each circles its garden on its own ring, tail beating.
    const fg = fishGeometry();
    fg.setAttribute('iSwim', new THREE.InstancedBufferAttribute(Float32Array.from(fishAt), 4));
    for (const [name, list3] of [['iTint', fishTint], ['iO', fishO], ['iX', fishX], ['iU', fishU]] as const) fg.setAttribute(name, new THREE.InstancedBufferAttribute(Float32Array.from(list3), 3));
    const fish = new THREE.MeshStandardNodeMaterial({ roughness: 0.35, metalness: 0, side: THREE.DoubleSide });
    const sw: N = attribute('iSwim', 'vec4');
    const a: N = sw.y.add(seaTime.mul(sw.z)).add(sin(seaTime.mul(0.31).add(sw.y.mul(3))).mul(0.25));
    const rad: N = sw.x.add(sin(a.mul(2).add(sw.y)).mul(0.6));
    const way: N = sw.z.sign();
    const q: N = positionGeometry;
    const beat: N = sin(seaTime.mul(9).add(sw.y.mul(20)).add(q.x.mul(14))).mul(smoothstep(0.03, -0.16, q.x)).mul(0.03);
    // Forward is along the ring: (-sin, cos) times the way round it goes; sideways is out from the middle.
    const fx: N = q.x.mul(sw.w).mul(way), fz: N = q.z.add(beat).mul(sw.w);
    // (Straight to the world: the instance matrices stay unused.)
    const eX: N = attribute('iX', 'vec3'), eU: N = attribute('iU', 'vec3'), eZ: N = cross(eX, eU);
    const px: N = cos(a).mul(rad.add(fz)).sub(sin(a).mul(fx)), pz: N = sin(a).mul(rad.add(fz)).add(cos(a).mul(fx));
    fish.positionNode = (attribute('iO', 'vec3') as N).add(eX.mul(px)).add(eU.mul(q.y.mul(sw.w).add(sin(a.mul(3)).mul(0.06)))).add(eZ.mul(pz));
    fish.normalNode = transformNormalToView(normalize(positionWorld));
    fish.colorNode = sunk((varying(attribute('iTint', 'vec3')) as N).mul(varying(attribute('shade', 'float'))));
    fish.name = 'reef-fish';
    const fmesh = new THREE.InstancedMesh(fg, fish, fishO.length / 3), none = new THREE.Matrix4();
    for (let n = 0; n < fmesh.count; n++) fmesh.setMatrixAt(n, none);
    fmesh.name = 'reef-fish';
    fmesh.frustumCulled = false;
    this.group.add(fmesh);
  }
}

/** Colour seen through the water above it: reds go first, a little blue-green comes in. */
function sunk(c: N): N {
  const depth: N = clamp((float(R) as N).sub(positionWorld.length()), 0, 3);
  return c.mul(mix(vec3(1), vec3(0.45, 0.82, 0.84), smoothstep(0, 1.3, depth))).add(vec3(0.0, 0.03, 0.033).mul(smoothstep(0, 1.3, depth)));
}

/** A landmark's own axes: x along its grid axis, z across it (as the rules count), and its middle; metres. */
class Frame {
  readonly up: V;
  readonly x: V;
  readonly z: V;
  constructor(private readonly m: ShoreMark, private readonly ground: Ground) {
    this.up = this.dir(0, 0);
    this.x = this.dir(64, 0).sub(this.up);
    this.x.addScaledVector(this.up, -this.x.dot(this.up)).normalize();
    // (Square to x, on the side the rules count as across.)
    this.z = new THREE.Vector3().crossVectors(this.x, this.up);
    if (this.z.dot(this.dir(0, 64).sub(this.up)) < 0) this.z.negate();
  }
  /** The direction `a` along and `b` across, in 1/256 cells (as src/sim/boulders.ts places its obstacles). */
  dir(a: number, b: number): V {
    const { face, ci, cj, di, dj } = this.m, o = [0, 0, 0];
    cubeToDir(face, ci + (di * a - dj * b) / 256, cj + (dj * a + di * b) / 256, o);
    return new THREE.Vector3(o[0], o[1], o[2]).normalize();
  }
  /** A point there, h metres above the ground. */
  at(a: number, b: number, h: number): V {
    const d = this.dir(a, b);
    return d.multiplyScalar(R + this.ground(d.x, d.y, d.z) + h);
  }
  /** The direction x, z metres from the middle. */
  flat(x: number, z: number): V {
    return this.up.clone().multiplyScalar(R).addScaledVector(this.x, x).addScaledVector(this.z, z).normalize();
  }
  groundAt(d: V): number {
    return this.ground(d.x, d.y, d.z);
  }
  /** Whether x, up, z turn the other way round (its faces must be turned over). */
  get mirrored(): boolean {
    return new THREE.Vector3().crossVectors(this.x, this.up).dot(this.z) < 0;
  }
}

/** Sets a part made in its own metres (z forward, y up) down at p, facing along fwd. */
function place(g: THREE.BufferGeometry, p: V, fwd: V, up: V): THREE.BufferGeometry {
  const z = fwd.clone().normalize(), x = new THREE.Vector3().crossVectors(up, z).normalize(), y = new THREE.Vector3().crossVectors(z, x);
  return g.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, z).setPosition(p));
}
/** From x forward to z forward. */
const turnX = (g: THREE.BufferGeometry): THREE.BufferGeometry => g.applyMatrix4(new THREE.Matrix4().makeRotationY(-Math.PI / 2));

/** An instance standing at p with `up` as its y, turned and sized. */
function stand(p: V, up: V, size: number, turn: number): THREE.Matrix4 {
  const e = new THREE.Vector3(0, 0, 1).cross(up);
  if (e.lengthSq() < 1e-6) e.set(1, 0, 0);
  e.normalize();
  const x = e.clone().multiplyScalar(Math.cos(turn)).addScaledVector(new THREE.Vector3().crossVectors(up, e), Math.sin(turn));
  const z = new THREE.Vector3().crossVectors(x, up);
  return new THREE.Matrix4().makeBasis(x.multiplyScalar(size), up.clone().multiplyScalar(size), z.multiplyScalar(size)).setPosition(p);
}

/** A sheet of rows (u 0..1) by sides (w 0..1, closed round), with smooth normals. Position only (or position, normal). */
function sheet(rows: number, sides: number, at: (u: number, w: number) => V, bare = true, each?: (u: number, w: number) => void): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  for (let a = 0; a <= rows; a++)
    for (let s = 0; s < sides; s++) {
      const p = at(a / rows, s / sides);
      each?.(a / rows, s / sides);
      pos.push(p.x, p.y, p.z);
    }
  for (let a = 0; a < rows; a++)
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides, i0 = a * sides + s, i1 = a * sides + s1, j0 = i0 + sides, j1 = i1 + sides;
      idx.push(i0, j0, i1, i1, j0, j1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  outward(g, pos);
  if (!bare || pos[1] ** 2 + pos[0] ** 2 + pos[2] ** 2 > 1e4) g.computeVertexNormals();
  return g;
}

/** Turns a sheet lying on the planet over if it faces the ground. */
function outward(g: THREE.BufferGeometry, pos: number[]): void {
  if (pos[0] ** 2 + pos[1] ** 2 + pos[2] ** 2 < 1e4) return;
  const ix = g.index!, A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  let sum = 0;
  for (let t = 0; t < ix.count; t += 3) {
    A.fromArray(pos, ix.getX(t) * 3); B.fromArray(pos, ix.getX(t + 1) * 3); C.fromArray(pos, ix.getX(t + 2) * 3);
    sum += B.sub(A).cross(C.sub(A)).dot(A);
  }
  if (sum < 0) for (let t = 0; t < ix.count; t += 3) { const x = ix.getX(t + 1); ix.setX(t + 1, ix.getX(t + 2)); ix.setX(t + 2, x); }
}

/**
 * One Great Shell, as a real one grows: a tube that winds round an axis, drawing in and climbing by the same share every
 * turn. Its mouth stands on the landmark's point, open to the way in; the coil lies to one side of it.
 */
function shellGeometry(f: Frame, seed: number): THREE.BufferGeometry {
  const TURNS = 4.2, ROWS = 250, SIDES = 60, K = Math.log(2.05) / (Math.PI * 2);
  const r0 = 2.35, p0 = 2.45, H = 4.9, y0 = 0.62;
  const pos: number[] = [], uvs: number[] = [], inner: number[] = [], deep: number[] = [], shade: number[] = [], lift: number[] = [], idx: number[] = [];
  // It lies with the slope of the beach: the lowest of the sand on each side of its coil decides how the bed under it falls.
  const g0 = f.groundAt(f.up), far = Math.min(...[-2.5, 0, 2].map((a) => f.groundAt(f.flat(a, -5.4)))), seaward = f.groundAt(f.flat(-3.4, -2.4)), landward = f.groundAt(f.flat(2.4, -2.4));
  const across = clamp1((g0 - far) / 5.4), along = clamp1((landward - seaward) / 5.8), base = g0 - 0.3;
  const tilt = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.08, 0, 0.33));
  const v = new THREE.Vector3();
  /** The surface at angle th back from the lip, ph round the tube; `wall` 1 outside .. 0.93 the inside skin. */
  const at = (th: number, ph: number, wall: number): V => {
    const e = Math.exp(-K * th), c = Math.cos(ph), s = Math.sin(ph);
    const lip = Math.exp(-th / 0.12);
    // Growth ribs across the whorl, a row of blunt knobs on its shoulder, and a flared, chipped lip.
    const knob = Math.max(0, Math.cos(th * 5.5)) ** 3 * Math.exp(-(((ph - 0.95) / 0.3) ** 2));
    const rib = 0.012 * Math.sin(th * 46) + 0.02 * Math.sin(th * 17 + 1.2 * s);
    const rough = wall === 1 ? rib + 0.17 * knob + 0.02 * valueNoise(th * 3, ph * 2, seed) : 0;
    const rho = p0 * e * (wall + rough + 0.09 * lip);
    const r = r0 * e + c * rho;
    const y = y0 + H * (1 - e) + (s * 1.12 + 0.16 * Math.max(0, s) ** 3) * rho;
    // (At th = 0 the tube's middle is at x = 0; the axis lies r0 to the side the obstacles stand on.)
    v.set(Math.cos(th) * r - r0, y, Math.sin(th) * r).applyMatrix4(tilt);
    // Along = the way in, across = away from the coil.
    const d = f.flat(v.z - 0.9, v.x);
    return d.multiplyScalar(R + base + v.y + across * v.x + along * (v.z - 0.9));
  };
  const face = (rows: number, thEnd: number, wall: number): number[][] => {
    const grid: number[][] = [];
    for (let a = 0; a <= rows; a++) {
      const row: number[] = [];
      for (let s = 0; s <= SIDES; s++) {
        const ph = (s / SIDES) * Math.PI * 2 - Math.PI;
        const chip = 0.05 * valueNoise(ph * 2.2, seed, 1) + 0.03 * valueNoise(ph * 7, seed, 4);
        const u = a / rows, th = chip * (1 - u) + thEnd * u;
        const p = at(th, ph, wall === 1 ? 1 : 0.955 - 0.03 * Math.min(1, th * 4));
        row.push(pos.length / 3);
        pos.push(p.x, p.y, p.z);
        lift.push(p.length() - R - f.groundAt(p.clone().normalize()));
        const e = Math.exp(-K * th);
        uvs.push(((1 - e) / K) * r0 * 0.24, (s / SIDES) * 1.35 + seed * 0.17);
        inner.push(wall === 1 ? 0 : 1);
        deep.push(wall === 1 ? 0 : Math.min(1, th / 1.9));
        // Dark in the seam where a whorl meets the one before it.
        const seam = Math.exp(-(((Math.abs(ph) - Math.PI) / 0.5) ** 2)) + 0.8 * Math.exp(-(((ph - 1.95) / 0.4) ** 2)) * Math.min(1, th / 3);
        shade.push(Math.max(0.35, 1 - 0.5 * Math.min(1, seam)));
      }
      grid.push(row);
    }
    for (let a = 0; a < rows; a++)
      for (let s = 0; s < SIDES; s++) idx.push(grid[a][s], grid[a + 1][s], grid[a][s + 1], grid[a][s + 1], grid[a + 1][s], grid[a + 1][s + 1]);
    return grid;
  };
  const out = face(ROWS, TURNS * Math.PI * 2, 1);
  const inn = face(36, 2.6, 0);
  // The lip joins the two skins.
  for (let s = 0; s < SIDES; s++) idx.push(out[0][s], out[0][s + 1], inn[0][s], out[0][s + 1], inn[0][s + 1], inn[0][s]);
  // Keep the outside facing out whichever way round this one coils.
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  for (const [n, a] of [['inner', inner], ['deep', deep], ['shade', shade], ['lift', lift]] as const) g.setAttribute(n, new THREE.Float32BufferAttribute(a, 1));
  if (f.mirrored) for (let t = 0; t < idx.length; t += 3) { const x = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = x; }
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Starfish, anemones and urchins: their own colour with a grain. */
function creature(rough: number, bands: number): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: rough, metalness: 0, side: THREE.DoubleSide });
  const shade: N = varying(attribute('shade', 'float'));
  const grain: N = mx_noise_float(positionWorld.mul(bands ? 60 : 30)).mul(0.3).add(0.95);
  m.colorNode = mix(varying(attribute('iTint', 'vec3')).mul(grain), vec3(0.75, 0.62, 0.45), shade.sub(1).max(0).mul(0.8)).mul(shade.min(1));
  m.name = bands ? 'starfish' : 'pool-creature';
  return m;
}

const bag = (): { pos: number[]; shade: number[]; idx: number[] } => ({ pos: [], shade: [], idx: [] });
function finish(b: { pos: number[]; shade: number[]; idx: number[] }): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('shade', new THREE.Float32BufferAttribute(b.shade, 1));
  g.setIndex(b.idx);
  g.computeVertexNormals();
  return g;
}
/** A round stalk through points with a radius and shade at each. */
function stalk(b: ReturnType<typeof bag>, pts: V[], rad: number[], shade: number[], sides: number): void {
  const o = b.pos.length / 3, t = new THREE.Vector3(), n1 = new THREE.Vector3(), n2 = new THREE.Vector3(), q = new THREE.Vector3();
  pts.forEach((p, a) => {
    t.copy(pts[Math.min(pts.length - 1, a + 1)]).sub(pts[Math.max(0, a - 1)]).normalize();
    n1.set(Math.abs(t.y) > 0.9 ? 1 : 0, Math.abs(t.y) > 0.9 ? 0 : 1, 0).cross(t).normalize();
    n2.crossVectors(t, n1);
    for (let s = 0; s < sides; s++) {
      const an = (s / sides) * Math.PI * 2;
      q.copy(p).addScaledVector(n1, Math.cos(an) * rad[a]).addScaledVector(n2, Math.sin(an) * rad[a]);
      b.pos.push(q.x, q.y, q.z);
      b.shade.push(shade[a]);
    }
  });
  for (let a = 0; a < pts.length - 1; a++)
    for (let s = 0; s < sides; s++) { const s1 = (s + 1) % sides, i0 = o + a * sides + s, i1 = o + a * sides + s1; b.idx.push(i0, i1, i0 + sides, i1, i1 + sides, i0 + sides); }
}

/** One unit across: five plump arms, a pale ridge of knobs down each. */
function starGeometry(): THREE.BufferGeometry {
  const b = bag(), SP = 60, RG = 8;
  for (let a = 0; a <= RG; a++)
    for (let s = 0; s < SP; s++) {
      const an = (s / SP) * Math.PI * 2, arm = 0.5 + 0.5 * Math.cos(an * 5), reach = 0.17 + 0.36 * arm ** 1.7 + 0.03 * Math.sin(an * 2 + 1);
      const u = a / RG, d = u * reach;
      const h = 0.1 * Math.sqrt(Math.max(0, 1 - u ** 2.4)) * (0.55 + 0.45 * arm) * (1 - 0.45 * u);
      b.pos.push(Math.cos(an) * d, h - 0.008, Math.sin(an) * d);
      b.shade.push(0.62 + 0.38 * (1 - u) + (arm > 0.96 && a % 2 === 0 ? 0.7 : 0) + (u < 0.2 ? 0.2 : 0));
    }
  for (let a = 0; a < RG; a++) for (let s = 0; s < SP; s++) { const s1 = (s + 1) % SP, i0 = a * SP + s, i1 = a * SP + s1; b.idx.push(i0, i1, i0 + SP, i1, i1 + SP, i0 + SP); }
  return finish(b);
}

/** A short stem and two rings of soft arms, curling out. */
function anemoneGeometry(): THREE.BufferGeometry {
  const b = bag(), V = (x: number, y: number, z: number): V => new THREE.Vector3(x, y, z);
  stalk(b, [V(0, -0.1, 0), V(0, 0.2, 0), V(0, 0.42, 0), V(0, 0.45, 0)], [0.34, 0.28, 0.33, 0.02], [0.35, 0.5, 0.6, 0.7], 12);
  for (let k = 0; k < 30; k++) {
    const an = k * 2.39996, r = 0.12 + 0.2 * Math.sqrt(k / 30), c = Math.cos(an), s = Math.sin(an), o = 0.25 + 0.55 * (k / 30), l = 0.42 + 0.12 * hashU(k, 3);
    stalk(b, [V(c * r, 0.42, s * r), V(c * (r + o * 0.35), 0.42 + l * 0.7, s * (r + o * 0.35)), V(c * (r + o), 0.42 + l * (1 - 0.5 * o), s * (r + o))], [0.05, 0.045, 0.028], [0.7, 0.95, 1.7], 5);
  }
  return finish(b);
}

function urchinGeometry(): THREE.BufferGeometry {
  const b = bag(), o = new THREE.Vector3(), d = new THREE.Vector3();
  for (let k = 0; k < 90; k++) {
    const y = 1 - (k / 90) * 1.35, r = Math.sqrt(Math.max(0, 1 - y * y)), an = k * 2.39996;
    d.set(Math.cos(an) * r, y, Math.sin(an) * r);
    stalk(b, [o.clone().addScaledVector(d, 0.2).setY(0.4 + d.y * 0.2), o.clone().addScaledVector(d, 1.05 + 0.2 * hashU(k, 1)).setY(0.4 + d.y * 1.05)], [0.07, 0.008], [0.5, 1.15], 4);
  }
  return finish(b);
}

/** A thicket of forking branches, 1 m high; shade runs up to 1 at the tips. */
function staghornGeometry(): THREE.BufferGeometry {
  const b = bag(), rnd = mulberry(0x57a6);
  const grow = (p: V, d: V, len: number, r: number, level: number): void => {
    const mid = p.clone().addScaledVector(d, len * 0.5), end = p.clone().addScaledVector(d, len).add(new THREE.Vector3(0, len * 0.12, 0));
    const tip = level === 0, h = (y: number): number => Math.min(0.68, 0.3 + y * 0.45);
    stalk(b, [p, mid, end, ...(tip ? [end.clone().addScaledVector(d, r * 0.8)] : [])], [r, r * 0.9, r * (tip ? 0.7 : 0.8), ...(tip ? [0.004] : [])], [h(p.y), tip ? 0.7 : h(mid.y), tip ? 1 : h(end.y), ...(tip ? [1] : [])], level > 1 ? 6 : 4);
    if (tip) return;
    const n = level === 3 ? 3 : 2 + (rnd() < 0.3 ? 1 : 0);
    for (let k = 0; k < n; k++) {
      const an = (k / n) * 6.283 + rnd() * 1.4, spread = 0.5 + rnd() * 0.35;
      const e = new THREE.Vector3(Math.cos(an), 0, Math.sin(an)), nd = d.clone().addScaledVector(e, spread).add(new THREE.Vector3(0, 0.12, 0)).normalize();
      grow(end, nd, len * (0.72 + rnd() * 0.18), r * 0.76, level - 1);
    }
  };
  for (let k = 0; k < 4; k++) {
    const an = (k / 4) * 6.283 + rnd(), d = new THREE.Vector3(Math.cos(an) * 0.75, 0.75, Math.sin(an) * 0.75).normalize();
    grow(new THREE.Vector3(Math.cos(an) * 0.06, -0.05, Math.sin(an) * 0.06), d, 0.27, 0.062, 3);
  }
  return finish(b);
}

/** A lumpy dome, 1 m high and wider than that, its picture laid over it from above and folded down the sides. */
function brainGeometry(): THREE.BufferGeometry {
  const RG = 14, SP = 34, b = bag(), uvs: number[] = [];
  for (let a = 0; a <= RG; a++)
    for (let s = 0; s < SP; s++) {
      const th = (a / RG) * 1.85, an = (s / SP) * Math.PI * 2, n = 1 + 0.07 * valueNoise(Math.cos(an) * Math.sin(th) * 2, Math.cos(th) * 2, Math.sin(an) * Math.sin(th) * 2);
      b.pos.push(Math.cos(an) * Math.sin(th) * 0.78 * n, 0.18 + Math.cos(th) * 0.8 * n, Math.sin(an) * Math.sin(th) * 0.78 * n);
      b.shade.push(Math.max(0.15, 1 - (a / RG) ** 3));
      uvs.push(0.5 + Math.cos(an) * th * 0.5, 0.5 + Math.sin(an) * th * 0.66);
    }
  for (let a = 0; a < RG; a++) for (let s = 0; s < SP; s++) { const s1 = (s + 1) % SP, i0 = a * SP + s, i1 = a * SP + s1; b.idx.push(i0, i1, i0 + SP, i1, i1 + SP, i0 + SP); }
  const g = finish(b);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return g;
}

/** A clump of open tubes, 1 m high; shade falls to 0 down inside each. */
function spongeGeometry(): THREE.BufferGeometry {
  const b = bag(), rnd = mulberry(0x5b0);
  for (let k = 0; k < 13; k++) {
    const an = k * 2.4, d = 0.05 + 0.2 * Math.sqrt(k / 13), h = (1 - 0.62 * (k / 13)) * (0.8 + rnd() * 0.25), r = 0.075 + rnd() * 0.045, lean = 0.2 + 0.5 * (k / 13);
    const dir = new THREE.Vector3(Math.cos(an) * lean, 1, Math.sin(an) * lean).normalize(), o = new THREE.Vector3(Math.cos(an) * d, -0.05, Math.sin(an) * d);
    const P = (t: number): V => o.clone().addScaledVector(dir, h * t);
    stalk(b, [P(0), P(0.3), P(0.7), P(0.97), P(1), P(0.98), P(0.7)], [r * 0.6, r * 0.8, r * 0.95, r * 1.08, r * 0.95, r * 0.72, r * 0.6], [0.35, 0.5, 0.65, 0.85, 1, 0.5, 0], 11);
  }
  return finish(b);
}

/** The sea fan's card, bent a little, its light from above like the plants' (so both sides match). */
function fanGeometry(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1.05, 1.05, 6, 6).translate(0, 0.5, 0);
  const p = g.attributes.position as THREE.BufferAttribute, n = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) { p.setZ(i, 0.16 * (p.getX(i) * 1.6) ** 2); n.setXYZ(i, 0, 0.8, 0.6); }
  g.setAttribute('shade', new THREE.Float32BufferAttribute(new Float32Array(p.count).fill(1), 1));
  return g;
}

/** A small deep-bodied fish 22 cm long, nose to +x. */
function fishGeometry(): THREE.BufferGeometry {
  const b = bag(), RG = 9, SP = 8;
  for (let a = 0; a <= RG; a++) {
    const t = a / RG, x = 0.11 - 0.19 * t, h = 0.052 * Math.sin(Math.PI * Math.min(1, t * 0.93 + 0.05)) ** 0.8 + 0.004, w = h * 0.38;
    for (let s = 0; s < SP; s++) { const an = (s / SP) * Math.PI * 2; b.pos.push(x, Math.sin(an) * h, Math.cos(an) * w); b.shade.push(t > 0.12 && t < 0.24 ? 0.12 : 0.75 + 0.35 * -Math.sin(an)); }
  }
  for (let a = 0; a < RG; a++) for (let s = 0; s < SP; s++) { const s1 = (s + 1) % SP, i0 = a * SP + s, i1 = a * SP + s1; b.idx.push(i0, i0 + SP, i1, i1, i0 + SP, i1 + SP); }
  const o = b.pos.length / 3;
  b.pos.push(-0.07, 0, 0, -0.13, 0.05, 0, -0.112, 0, 0, -0.13, -0.05, 0, 0.03, 0.045, 0, -0.04, 0.078, 0, -0.055, 0.03, 0);
  b.shade.push(0.8, 0.6, 0.6, 0.6, 0.7, 0.6, 0.7);
  b.idx.push(o, o + 1, o + 2, o, o + 2, o + 3, o + 4, o + 5, o + 6);
  return finish(b);
}

function load(name: string): THREE.Texture {
  const t = new KeptTextureLoader().load(`${import.meta.env.BASE_URL}textures/landmarks/${name}`);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const clamp1 = (x: number): number => Math.max(-0.35, Math.min(0.35, x));
const hashU = (a: number, b: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
function mulberry(a: number): () => number {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
