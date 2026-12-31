/* eslint-disable @typescript-eslint/no-explicit-any */
// Three looks for each kind of Food Source, tried in the running game.
import * as THREE from 'three/webgpu';
import { GROVE_LOOKS, GroveView, type GroveLook } from '../../src/render/groveView';
import { sdfGeometry } from '../../src/render/sdfModel';
import { deerBones, poseDeer, gullGeometry } from '../../src/render/wildlife';
import { earth, Frame, G, hash, height, hideGrove, layer, mat, put, R, rock, S, shape, source, type P2 } from './lib';

export const frameOf = (id: number): Frame => {
  const g = source(id), ang = (g.facing < 0 ? 0 : g.facing);
  const p = g.p, gr = S.world.units.graph, FD = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  // (Ahead: along the grid the way its Storehouse faces.)
  const n1 = Math.round(Math.sqrt(S.world.terrain.heights[0].length)), [di, dj] = FD[ang], a = [...Array(gr.count).keys()].find((k) => gr.face[k] === g.face && gr.idx[k] === (g.j + dj * 3) * n1 + g.i + di * 3)!;
  const l = Math.hypot(p[0], p[1], p[2]), q = [0, 1, 2].map((k) => gr.pos[a * 3 + k] / l - p[k] / l);
  return new Frame(p, q);
};

// ---------------------------------------------------------------- berries
const LOOK0 = 40;
const add = (n: number, l: Partial<GroveLook>): number => { (GROVE_LOOKS as GroveLook[])[LOOK0 + n] = { ...GROVE_LOOKS[0], ...l } as GroveLook; return LOOK0 + n; };
const RED = [0xc2121c, 0xa80f22, 0xd8301f], BLACK = [0x2c1236, 0x401a4a, 0x5a1a3a], GOLD = [0xf08a18, 0xe8a024, 0xd86a14];
export function berries(id: number, kind: 'thicket' | 'orchard' | 'bramble', court = 0): void {
  hideGrove(id);
  const F = frameOf(id), g = layer('berries'), view = new GroveView({ groves: [], version: 0 } as any, S.plantTextures, (x, y, z) => S.heightField.groundDir(x, y, z)) as any;
  const plant = (terrain: number, at: P2[]): void => {
    if (!at.length) return;
    const ps = at.map(([x, z]) => ({ p: F.dir(x, z).toArray(), stand: [0, 0, 0] }));
    const d = view.build({ id: 1 + Math.floor(hash(terrain + at.length) * 900), p: ps[0].p, plants: ps.slice(1), terrain, bare: false, links: [] });
    d.group.traverse((o: any) => { o.frustumCulled = false; });
    g.add(d.group);
  };
  const free = ([x, z]: P2): boolean => Math.hypot(x, z) > court;
  const spread = (n: number, r0: number, r1: number, gap: number, seed: number, keep = (_: P2): boolean => true): P2[] => {
    const out: P2[] = [];
    for (let k = 0; k < n * 30 && out.length < n; k++) {
      const a = hash(seed + k * 1.3) * 6.283, r = Math.sqrt(r0 * r0 + (r1 * r1 - r0 * r0) * hash(seed + k * 2.7)), p: P2 = [Math.cos(a) * r, Math.sin(a) * r];
      if (keep(p) && free(p) && out.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) > gap)) out.push(p);
    }
    return out;
  };
  // (A way in from the front, a clearing in the middle.)
  const way = ([x, z]: P2): boolean => !(z > 0 && Math.abs(x) < 1.6);
  if (kind === 'thicket') {
    plant(add(0, { leaf: 2.3, r: 0.11, n: 62, colours: RED }), spread(15, 3.4, 10.5, 2.2, 3, way));
    plant(add(1, { leaf: 1.7, r: 0.1, n: 46, colours: BLACK }), spread(11, 3.0, 11, 2.2, 90, way));
    plant(add(2, { leaf: 1.35, r: 0.09, n: 40, colours: RED }), spread(9, 2.8, 12, 2.4, 170, way));
  } else if (kind === 'orchard') {
    const trees: P2[] = [];
    for (let k = 0; k < 9; k++) { const a = 0.35 + (k / 9) * 6.283 + 0.25 * (hash(k) - 0.5), r = k % 2 ? 6.2 : 9.4; trees.push([Math.sin(a + 0.35) * r, Math.cos(a + 0.35) * r]); }
const stand = trees.filter(way).filter(free);
    // (Each tree: a few stems from one foot, their crowns grown together into a round head.)
    [[0, 0, 2.6], [0.85, 0.2, 1.7], [-0.5, 0.75, 1.9], [-0.55, -0.7, 1.6], [0.35, -0.85, 2.0]].forEach(([dx, dz, lift], n) => plant(add(8 + n, { leaf: 1.55, lift, r: 0.115, n: 46, colours: RED }), stand.map(([x, z], k): P2 => { const c = Math.cos(k * 2.1), q = Math.sin(k * 2.1); return [x + dx * c - dz * q, z + dx * q + dz * c]; })));
    plant(add(4, { leaf: 1.5, r: 0.1, n: 44, colours: GOLD }), spread(12, 3.2, 10.5, 2.1, 33, (p) => way(p) && trees.every((t) => Math.hypot(t[0] - p[0], t[1] - p[1]) > 1.7)));
  } else {
    // Three long banks of bramble round a clearing, thick and low, one kind of berry each.
    [[RED, 0.75, 6.2], [BLACK, 2.75, 7.6], [GOLD, 4.7, 6.4]].forEach(([c, a0, r], n) => {
      const at: P2[] = [];
      for (let k = 0; k < 11; k++) for (const w of [0, 1.5]) { const a = (a0 as number) + (k - 5) * 0.15, q = (r as number) + w + 0.5 * Math.sin(k * 1.7); at.push([Math.sin(a) * q + 0.4 * (hash(k + n) - 0.5), Math.cos(a) * q + 0.4 * (hash(k * 3 + n) - 0.5)]); }
      plant(add(5 + n, { leaf: 1.75 - 0.1 * n, r: 0.105, n: 44, colours: c as number[] }), at.filter(free));
    });
  }
  if (!court) earth([[...F.up.toArray(), ...F.z.toArray(), 2.6, 3.4, 0.37, 0.75]], [{ d: F.up, r: 14 }]);
}

// ---------------------------------------------------------------- hunting
const lin = (h: number): THREE.Color => new THREE.Color(h);
/** A wild ox: a great shoulder hump, a shaggy dark coat, a low broad head with wide horns. Head down (graze) or up. */
export function ox(graze: boolean): THREE.BufferGeometry {
  const hy = graze ? 0.62 : 1.18, hz = graze ? 1.12 : 1.24, P: any[] = [
    { kind: 'ell', bone: 0, c: [0, 1.12, -0.35], r: [0.36, 0.42, 0.72] }, { kind: 'ell', bone: 0, c: [0, 1.3, 0.42], r: [0.38, 0.58, 0.52] }, { kind: 'ell', bone: 0, c: [0, 1.68, 0.36], r: [0.2, 0.26, 0.4], k: 0.2 },
    { kind: 'cone', bone: 0, a: [0, 1.25, 0.7], b: [0, hy + 0.1, hz - 0.15], ra: 0.34, rb: 0.24 }, { kind: 'ell', bone: 0, c: [0, hy, hz], r: [0.21, 0.24, 0.26] }, { kind: 'cone', bone: 0, a: [0, hy - 0.05, hz + 0.1], b: [0, hy - 0.26, hz + 0.3], ra: 0.16, rb: 0.11, k: 0.08 },
    { kind: 'ell', bone: 0, c: [0, hy - 0.3, hz - 0.02], r: [0.08, 0.2, 0.1], k: 0.08 }, { kind: 'cone', bone: 0, a: [0, 1.3, -1.02], b: [0, 0.6, -1.14], ra: 0.05, rb: 0.04, k: 0.05 },
  ];
  for (const s of [-1, 1]) {
    P.push({ kind: 'cone', bone: 0, a: [0.2 * s, 0.95, 0.5], b: [0.2 * s, 0.05, 0.52], ra: 0.17, rb: 0.075, k: 0.08 }, { kind: 'cone', bone: 0, a: [0.21 * s, 1.0, -0.75], b: [0.2 * s, 0.5, -0.86], ra: 0.2, rb: 0.09, k: 0.1 }, { kind: 'cone', bone: 0, a: [0.2 * s, 0.5, -0.86], b: [0.2 * s, 0.05, -0.8], ra: 0.085, rb: 0.07, k: 0.06 });
    P.push({ kind: 'cone', bone: 0, a: [0.14 * s, hy + 0.14, hz], b: [0.42 * s, hy + 0.12, hz + 0.02], ra: 0.065, rb: 0.05, k: 0.03 }, { kind: 'cone', bone: 0, a: [0.42 * s, hy + 0.12, hz + 0.02], b: [0.54 * s, hy + 0.42, hz + 0.06], ra: 0.048, rb: 0.014, k: 0.02 });
  }
  const dark = lin(0x2a1a10), back = lin(0x6b4526), mane = lin(0x3a2415), horn = lin(0xd8c9a4), nose = lin(0x120c09);
  return sdfGeometry(P, { cell: 0.035, k: 0.16, bones: 0, paint: (x, y, z) => {
    if (Math.abs(x) > 0.23 && Math.abs(z - hz - 0.02) < 0.13 && y > hy + 0.03) return horn;
    if (z > hz + 0.24) return nose;
const q = (a: number): number => Math.sin(x * 11.3 * a + 1.7 * Math.sin(y * 7.1 * a) + 2.1 * Math.sin(z * 5.3 * a)), n = 0.9 + 0.13 * q(1) * q(2.3) + 0.1 * q(4.1), w = Math.max(0, Math.min(1, (z + 0.12 + 0.1 * q(1.7)) * 3.2)), c = back.clone().lerp(mane.clone().lerp(back, Math.max(0, y - 1.5) * 1.2), w * w * (3 - 2 * w));
    return c.lerp(dark, Math.max(0, Math.min(1, (0.85 - y) * 2))).multiplyScalar(n);
  } });
}
function beasts(g: THREE.Group, F: Frame, look: string, at: { p: P2; yaw: number; head: number; k?: number; lie?: boolean }[]): void {
  const geo = (l: string): THREE.BufferGeometry => S.herdView.shape(l), m = mat({ vertexColors: true, roughness: 0.88 });
  at.forEach((b, i) => {
    const l = look === 'deer' ? (i % 4 === 0 ? 'stag' : 'hind') : look, bones = deerBones(), mesh = new THREE.SkinnedMesh(geo(l), m);
    mesh.add(bones[0]); mesh.updateMatrixWorld(true); mesh.bind(new THREE.Skeleton(bones));
    mesh.matrixAutoUpdate = false; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;
    mesh.matrix.copy(F.at(b.p[0], b.p[1], b.yaw, (b.k ?? 1), b.lie ? -0.62 * (b.k ?? 1) : 0));
    g.add(mesh);
    poseDeer({ id: i, speed: 0, gait: i * 0.37, head: b.head }, bones, 3 + i);
    if (b.lie) for (const k of [3, 5, 7, 9]) { bones[k].rotation.x -= 1.35; bones[k + 1].rotation.x += 2.4; }
  });
}
export function hunting(id: number, kind: 'meadow' | 'pool' | 'oxen'): void {
  hideGrove(id);
  const F = frameOf(id), g = layer('hunting'), pale = mat({ color: 0xb9b2a4 }), grey = mat({ color: 0x77716a });
  const herd = (n: number, r0: number, r1: number, seed: number, gap: number, inward = 0): { p: P2; yaw: number; head: number; k: number; lie: boolean }[] => {
    const out: any[] = [];
    for (let k = 0; k < 900 && out.length < n; k++) {
      const a = hash(seed + k) * 6.283, r = Math.sqrt(r0 * r0 + (r1 * r1 - r0 * r0) * hash(seed + k * 2.3)), p: P2 = [Math.cos(a) * r, Math.sin(a) * r];
      if (out.some((o) => Math.hypot(o.p[0] - p[0], o.p[1] - p[1]) < gap)) continue;
      const i = out.length;
      out.push({ p, yaw: inward ? Math.atan2(-p[0], -p[1]) + 0.5 * (hash(i) - 0.5) : 0.9 + 1.5 * (hash(seed + i * 5) - 0.5), head: i % 4 === 0 ? -0.6 : 1, k: i % 6 === 5 ? 0.72 : 1.15, lie: false });
    }
    return out;
  };
  if (kind === 'meadow') {
    beasts(g, F, 'deer', herd(16, 0, 9.5, 5, 2.3));
    earth([[...F.up.toArray(), ...F.z.toArray(), 4.2, 4.6, 0.21, 0.55]], [{ d: F.up, r: 16 }]);
  } else if (kind === 'pool') {
    // A muddy pool with a salt rock: they come to drink and stand round it.
    const flat = F.h(0, 0); shape(F, 15, (x, z, h) => { const w = Math.max(0, Math.min(1, (15 - Math.hypot(x, z)) / 7)); return h + (flat - h) * w * w * (3 - 2 * w); });
    shape(F, 12, (x, z, h) => { const q = Math.hypot(x / 1.25, z), d = Math.max(0, 1 - q / 5.6); return h - 0.75 * Math.min(1, d * 2.2); });
    const lvl = Math.min(...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => F.h(Math.sin(k * 0.785) * 5.6, Math.cos(k * 0.785) * 4.4)));
    const w = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), P = w.attributes.position as THREE.BufferAttribute;
    for (let k = 1; k < P.count; k++) { const a = Math.atan2(P.getZ(k), P.getX(k)), r = 1 + 0.1 * Math.sin(a * 3 + 1) + 0.06 * Math.sin(a * 5); P.setXYZ(k, P.getX(k) * r * 5.2, 0, P.getZ(k) * r * 4.1); }
    const M = F.at(0, 0); M.setPosition(F.up.clone().multiplyScalar(R + lvl - 0.22));
    put(g, w, mat({ color: 0x2c4a48, roughness: 0.06, metalness: 0.15 }), M, false);
    for (let k = 0; k < 13; k++) { const a = k * 0.483 + 0.2, r = 1 + 0.12 * Math.sin(a * 3 + 1); put(g, rock(0.28 + 0.3 * hash(k), k), k % 3 ? grey : pale, F.at(Math.cos(a) * 5.7 * r, Math.sin(a) * 4.5 * r, k, 1, 0.02)); }
    put(g, rock(1.15, 5, 0.95), pale, F.at(-4.2, -3.6, 0.4, 1, 0.3)); put(g, rock(0.7, 8, 0.9), pale, F.at(-5.4, -2.8, 0.4, 1, 0.15));
    beasts(g, F, 'deer', [...herd(10, 6.6, 8.2, 11, 2.4, 1), ...herd(5, 9.2, 11.5, 60, 3)].map((b) => ({ ...b, lie: false })));
    earth([[...F.up.toArray(), ...F.z.toArray(), 6.2, 5.8, 0.6, 0.95]], [{ d: F.up, r: 16 }]);
  } else {
    const m = mat({ vertexColors: true, roughness: 0.95 }), up = ox(false), down = ox(true);
    herd(11, 0, 9.8, 23, 3.3).forEach((b, i) => put(g, i % 3 === 0 ? up : down, m, F.at(b.p[0], b.p[1], b.yaw + (hash(i * 7) - 0.5) * 1.4, i % 5 === 4 ? 0.62 : 1.02)));
    // Bones and rubbing stones of the old kills.
    for (let k = 0; k < 4; k++) put(g, rock(0.5 + 0.35 * hash(k + 3), k + 20), grey, F.at(-9 + 2 * hash(k), 7 - 2.2 * k * 0.6, k, 1, 0.1));
    earth([[...F.up.toArray(), ...F.z.toArray(), 5.4, 5.4, 0.45, 0.8]], [{ d: F.up, r: 16 }]);
  }
}

// ---------------------------------------------------------------- fishing
/** A fish 1 m long, nose to +z, back up. bend: its tail to one side. */
export function fish(bend: number, back: number, belly: number, side: number): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], idx: number[] = [], B = new THREE.Color(back), W = new THREE.Color(belly), I = new THREE.Color(side), c = new THREE.Color(), n = 14, m = 10;
  const at = (t: number): number => bend * (1 - t) ** 2;
  for (let k = 0; k <= n; k++) {
    const t = k / n, z = -0.42 + 0.92 * t, r = 0.02 + 0.13 * Math.sin(Math.PI * Math.min(1, t * 0.94 + 0.04)) ** 0.8;
    for (let j = 0; j < m; j++) {
      const a = (j / m) * 6.283, y = Math.sin(a);
      pos.push(Math.cos(a) * r * 0.62 + at(t), y * r, z);
      y > 0.35 ? c.copy(B) : y > -0.3 ? c.copy(I) : c.copy(W);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let k = 0; k < n; k++) for (let j = 0; j < m; j++) { const a = k * m + j, b = k * m + ((j + 1) % m); idx.push(a, a + m, b, b, a + m, b + m); }
  const fin = (q: number[][], h: THREE.Color): void => { const s = pos.length / 3; for (const p of q) { pos.push(p[0], p[1], p[2]); col.push(h.r, h.g, h.b); } for (let k = 1; k < q.length - 1; k++) idx.push(s, s + k, s + k + 1, s, s + k + 1, s + k); };
  const b0 = at(0), dark = B.clone().multiplyScalar(0.7);
  fin([[b0, 0, -0.38], [b0 * 1.35, 0.17, -0.62], [b0 * 1.15, 0, -0.52], [b0 * 1.35, -0.17, -0.62]], dark);
  fin([[at(0.62), 0.12, 0.16], [at(0.4), 0.24, 0.0], [at(0.36), 0.1, -0.1]], dark);
  for (const s of [-1, 1]) fin([[0.06 * s, -0.03, 0.24], [0.2 * s, -0.09, 0.1], [0.07 * s, -0.05, 0.12]], dark);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
export function fishing(id: number, kind: 'bay' | 'pools' | 'run'): void {
  hideGrove(id);
  const F = frameOf(id), g = layer('fishing');
  // The shore: a wide sandy beach, shallows to wade in as far as 17 m out, then the deep.
  const wide = 30, line = (x: number): number => kind === 'run' ? -7.5 + 1.2 * Math.sin(x / 5) : -8 + 4.5 * (1 - Math.min(1, (x / 17) ** 2)) * (kind === 'pools' ? 0.6 : 1) - (Math.abs(x) > 17 ? 1.5 : 0);
  shape(F, 40, (x, z, h) => {
    const s = z - line(x); // (metres inland of the waterline)
    let t = s > 0 ? Math.min(2.2, 0.03 + s * 0.13) : s > -16 ? -0.12 + s * 0.036 : -0.7 + (s + 16) * 0.32;
    if (kind === 'pools' && s < 0 && s > -16) t -= 0.15;
    if (kind === 'run' && s < -2 && s > -17) { const b = Math.sin(x * 0.32 + s * 0.12) * Math.cos(s * 0.42 + 1); if (b > 0.45) t = Math.max(t, -0.1 + (b - 0.45) * 0.8); }
    t = Math.max(-3.2, t);
    const w = Math.max(0, Math.min(1, (wide - Math.abs(x)) / 9)) * Math.max(0, Math.min(1, (17 - z) / 9)) * Math.max(0, Math.min(1, (z + 40) / 6));
    return h + (t - h) * w * w * (3 - 2 * w);
  });
  const stone = mat({ color: 0x6d6a66 }), wood = mat({ color: 0x8d8272 });
  const schools: { x: number; z: number; n: number; r: number; yaw: number; c: number }[] = kind === 'pools'
    ? [{ x: -4, z: -11, n: 26, r: 3.2, yaw: 1.2, c: 0 }, { x: 5, z: -12.5, n: 24, r: 3, yaw: -0.8, c: 1 }, { x: 0.5, z: -17, n: 20, r: 2.8, yaw: 2.2, c: 0 }]
    : kind === 'bay' ? [{ x: -6, z: -9.5, n: 26, r: 2.6, yaw: 1.4, c: 0 }, { x: 4, z: -8.5, n: 22, r: 2.4, yaw: 1.1, c: 0 }, { x: 10, z: -13, n: 22, r: 2.6, yaw: -1.3, c: 1 }, { x: -1, z: -14.5, n: 28, r: 3, yaw: 1.7, c: 1 }]
      : [{ x: -8, z: -13, n: 30, r: 3.6, yaw: 1.57, c: 1 }, { x: 1, z: -13.5, n: 34, r: 4, yaw: 1.57, c: 1 }, { x: 10, z: -13, n: 28, r: 3.4, yaw: 1.57, c: 1 }];
  const kinds = [[0x2f4a55, 0xdfe6e4, 0x9fb4b8], [0x7a3a2c, 0xf0c9a8, 0xd8653a]], shapes = kinds.map(([b, w, s]) => [-0.16, 0, 0.16].map((q) => fish(q, b, w, s)));
  const fm = mat({ vertexColors: true, roughness: 0.35, side: THREE.DoubleSide });
  S.__fish = (S.__fish ?? 0) + 1;
  for (const [n, s] of schools.entries()) for (let k = 0; k < s.n; k++) {
    const a = hash(n * 31 + k) * 6.283, r = s.r * Math.sqrt(hash(n * 17 + k * 2.1)), x = s.x + Math.cos(a) * r * 1.5, z = s.z + Math.sin(a) * r, h = F.h(x, z);
    if (h > -0.18) continue;
    const m = put(g, shapes[s.c][k % 3], fm, F.at(x, z, s.yaw + 0.5 * (hash(k * 3.3) - 0.5), 0.95 + 0.4 * hash(k), -0.02, 'sea'), false);
    m.renderOrder = 3;
  }
  // Leaping fish, each with its rings and spray.
  const foam = new THREE.MeshBasicNodeMaterial({ color: 0xf4fbfb, transparent: true, opacity: 0.75, depthWrite: false }), drop = mat({ color: 0xffffff, roughness: 0.2 });
  const leaps: P2[] = kind === 'run' ? [[-10, -12], [-7, -14.5], [-3, -12.2], [0, -15], [3, -12.4], [6, -14.2], [10, -12.4], [12.5, -14.6]] : [[-7, -10.5], [-3, -13.5], [2.5, -10], [6.5, -14], [10, -11.5]];
  leaps.forEach(([x, z], k) => {
    const yaw = 1.57 + 0.8 * (hash(k * 9) - 0.5), up = 0.75 + 0.6 * hash(k), M = F.at(x, z, yaw, 1.45, up, 'sea').multiply(new THREE.Matrix4().makeRotationX(-0.75 + 1.3 * hash(k * 5)));
    put(g, shapes[kind === 'run' ? 1 : k % 2][k % 2 ? 0 : 2], fm, M);
    for (const [off, r] of [[-0.9, 0.55], [-0.9, 1.0]] as const) { const o = put(g, new THREE.TorusGeometry(r, 0.045, 5, 40).rotateX(Math.PI / 2).scale(1, 0.25, 1), foam, F.at(x + Math.sin(yaw) * off, z + Math.cos(yaw) * off, 0, 1, 0.07, 'sea'), false); o.renderOrder = 4; }
    for (let q = 0; q < 14; q++) put(g, new THREE.IcosahedronGeometry(0.035 + 0.035 * hash(q + k), 0), drop, F.at(x + Math.sin(yaw) * -0.9 + 0.8 * (hash(q * 3 + k) - 0.5), z + Math.cos(yaw) * -0.9 + 0.8 * (hash(q * 5 + k) - 0.5), 0, 1, 0.15 + 0.9 * hash(q * 7 + k), 'sea'), false);
  });
  const log = (x: number, z: number, yaw: number, len: number, r: number, lift = 0): void => { const q = new THREE.CylinderGeometry(r * 0.75, r, len, 9, 4).rotateX(Math.PI / 2), P = q.attributes.position as THREE.BufferAttribute; for (let k = 0; k < P.count; k++) P.setY(k, P.getY(k) + 0.12 * Math.sin(P.getZ(k) * 1.1)); q.computeVertexNormals(); put(g, q, wood, F.at(x, z, yaw, 1, r * 0.7 + lift)); };
  if (kind === 'pools') {
    // Two arms of dark rock and a bar of boulders close a quiet pool: the tide brings the fish in.
    for (let k = 0; k < 40; k++) {
      const t = k / 39, a = Math.PI * (1.0 + t), x = Math.cos(a) * 13.5, z = -10.5 + Math.sin(a) * 11, gap = Math.abs(t - 0.62) < 0.045;
      if (gap) continue;
      const r = 0.85 + 0.75 * hash(k * 1.9);
      put(g, rock(r, k * 1.3, 0.75), stone, F.at(x + 0.8 * (hash(k) - 0.5), z + 0.8 * (hash(k * 2) - 0.5), k, 1, 0.1, F.h(x, z) < 0 ? 'sea' : 'ground'));
      if (k % 2) put(g, rock(r * 0.55, k * 2.3, 0.7), stone, F.at(x * 1.09, z - 0.9, k, 1, 0, F.h(x, z) < 0 ? 'sea' : 'ground'));
    }
    for (const [x, z, r] of [[-1.5, -12.5, 0.9], [2.2, -15.2, 1.1], [7.5, -9.6, 0.8]]) put(g, rock(r, x, 0.7), stone, F.at(x, z, x, 1, 0.05, 'sea'));
  } else if (kind === 'bay') { log(-9.5, -3.2, 0.5, 4.2, 0.2); log(12, -4.2, 1.9, 3, 0.16); log(12.8, -3.6, 1.2, 2, 0.12); }
  else { log(-11, -8, 1.2, 6, 0.3, 0.1); log(5, -9, 1.9, 5, 0.26, 0.05); log(13, -9.5, 0.8, 4, 0.2, 0.05); for (let k = 0; k < 9; k++) put(g, rock(0.45 + 0.5 * hash(k * 4), k + 2, 0.75), stone, F.at(-13 + k * 3.1, -11 - 5 * hash(k * 6), k, 1, 0, 'sea')); }
  // Gulls over it: the sign from afar.
  const gm = mat({ vertexColors: true, side: THREE.DoubleSide }), gl = gullGeometry();
  for (let k = 0; k < 6; k++) { const a = k * 1.05, M = F.at(Math.cos(a) * 7, -12 + Math.sin(a) * 5, a, 1.5, 5 + 2.5 * hash(k), 'sea'); for (const n of ['body', 'wingL', 'wingR']) if ((gl as any)[n]) put(g, (gl as any)[n], gm, n === 'body' ? M : M.clone().multiply(new THREE.Matrix4().makeTranslation(n === 'wingL' ? -0.045 : 0.045, 0.235, 0.035).multiply(new THREE.Matrix4().makeRotationZ((n === 'wingL' ? -1 : 1) * 0.3)))); }
}
export { G, height };
/** Bushes where they are wanted: [x, z, how high its leaves hang (0: from the ground), size], in one of the three berries. */
export function bushes(F: Frame, name: string, rows: { c: 'red' | 'black' | 'gold'; leaf: number; lift?: number; at: P2[] }[]): void {
  const g = layer(name), view = new GroveView({ groves: [], version: 0 } as any, S.plantTextures, (x, y, z) => S.heightField.groundDir(x, y, z)) as any;
  rows.forEach((r, n) => {
    const look = LOOK0 + 20 + n + 30 * (name.length % 7), ps = r.at.map(([x, z]) => ({ p: F.dir(x, z).toArray(), stand: [0, 0, 0] }));
    (GROVE_LOOKS as GroveLook[])[look] = { ...GROVE_LOOKS[0], leaf: r.leaf, lift: r.lift ?? 0, r: 0.105, n: 48, colours: { red: RED, black: BLACK, gold: GOLD }[r.c] } as GroveLook;
    const d = view.build({ id: 40 + n * 7, p: ps[0].p, plants: ps.slice(1), terrain: look, bare: false, links: [] });
    d.group.traverse((o: any) => { o.frustumCulled = false; });
    g.add(d.group);
  });
}
