import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, float, int, mix, normalize, positionLocal, positionWorld, sin, texture, transformNormalToView, userData, uv, varying, vec3 } from 'three/tsl';
import { cardBalls, type HoverTarget } from './hoverShape';
import { outlineMask } from './post';
import { R } from './terrainMath';
import { seaTime } from './sea';
import type { PlantTextures } from './groundcover';
import type { Food, Grove } from '../sim/food';
import { BERRIES } from '../sim/web';
import { cutDepth } from './cutDepth';
import type { SourceFrame } from './sourceFrame';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose. */
type N = any;
type V3 = [number, number, number];

/** How a terrain's food plant looks: its cards (plants.json names), trunk and fruit. Lengths in metres. */
export interface GroveLook {
  /** What the player reads. */
  name: string;
  cards: readonly string[];
  /** Its leaves' height, and how far off the ground they start (a trunk below them). */
  leaf: number;
  lift: number;
  /** How the fruit sits: over the leaves, hanging in bunches under a palm's crown, or on the ground round its foot. */
  fruit: 'bush' | 'bunch' | 'ground';
  r: number;
  /** Fruit on a full plant, its colours, how tall it is for its width. */
  n: number;
  colours: readonly number[];
  long?: number;
  /** Leaves browner or yellower (a tint). */
  tint?: V3;
}

/** By terrain (planetSettings GREENWOOD ..). */
export const GROVE_LOOKS: readonly GroveLook[] = [
  { name: 'Fruit trees', cards: ['leafy-shrub', 'berry-shrub'], leaf: 1.9, lift: 0, fruit: 'bush', r: 0.062, n: 34, colours: [0xa3121c, 0x8a0f2a, 0xb8231a] },
  { name: 'Date palms', cards: ['young-palm'], leaf: 2.6, lift: 2.3, fruit: 'bunch', r: 0.065, n: 42, colours: [0x8f4a14, 0xa8621c, 0x6e3510], long: 1.5 },
  { name: 'Jungle fruit trees', cards: ['leafy-shrub', 'elephant-ear'], leaf: 2.2, lift: 0.7, fruit: 'bush', r: 0.11, n: 20, colours: [0xe07a12, 0xd8520f, 0xe39a1c] },
  { name: 'Golden fruit trees', cards: ['bog-creeper', 'beach-creeper'], leaf: 1.15, lift: 0, fruit: 'ground', r: 0.21, n: 9, colours: [0x7f9a2e, 0x9aa63a, 0xb8a23c], long: 1.25 },
  { name: 'Amber fruit trees', cards: ['bearberry', 'dwarf-birch'], leaf: 0.95, lift: 0, fruit: 'bush', r: 0.055, n: 40, colours: [0xe58a1c, 0xeba33a, 0xd9661a] },
  { name: 'Marsh fruit trees', cards: ['arrow-leaf'], leaf: 1.5, lift: 0, fruit: 'ground', r: 0.13, n: 9, colours: [0xc9b48e, 0xb58ea0, 0xd6c6a4], long: 1.5 },
  { name: 'Ashfruit trees', cards: ['ash-shrub', 'leafy-shrub'], leaf: 1.9, lift: 0.4, fruit: 'bush', r: 0.075, n: 28, colours: [0x3a1736, 0x54203f, 0x2a1230], long: 1.2, tint: [0.72, 0.68, 0.62] },
  { name: 'Nut trees', cards: ['berry-shrub', 'red-huckleberry'], leaf: 2.3, lift: 1.1, fruit: 'bush', r: 0.06, n: 36, colours: [0x8a5a24, 0xa8743a, 0x6e4318] },
  { name: 'Crag fruit trees', cards: ['bilberry', 'leafy-shrub'], leaf: 1.15, lift: 0, fruit: 'bush', r: 0.055, n: 38, colours: [0xb01226, 0x8f0e30, 0xc7302a] },
  { name: 'Palm fruit', cards: ['young-palm'], leaf: 2.7, lift: 1.6, fruit: 'bunch', r: 0.1, n: 21, colours: [0xd9741a, 0xb84a14, 0xe0962a] },
];

const RED = [0xc2121c, 0xa80f22, 0xd8301f], BLACK = [0x5a1a3a, 0x401a4a, 0x7a1f3a], GOLD = [0xf08a18, 0xe8a024, 0xd86a14];
/** Plants of one sort in a grove: how they look, where they stand (m across, m ahead in the source's frame). */
export interface GroveRow { look: GroveLook; at: readonly (readonly [number, number])[] }
type P2 = readonly [number, number];
const plant = (base: GroveLook, l: Partial<GroveLook>): GroveLook => ({ ...base, cards: ['leafy-shrub', 'berry-shrub'], fruit: 'bush', long: 1, ...l });
/** A fruit tree: a few stems from one foot, their crowns grown together into a round head: [across, ahead, how high]. */
const STEMS = [[0, 0, 2.6], [0.85, 0.2, 1.7], [-0.5, 0.75, 1.9], [-0.55, -0.7, 1.6], [0.35, -0.85, 2.0]] as const;
/** The bushes in the court of the Storehouse, under its arbour (storeKit.ts), and the free places between them for its workers (foodWork.ts). */
export const COURT_BUSHES: readonly P2[] = [[-1.1, -0.9], [2, -0.9], [-1.0, 2.1], [0.4, -1.75], [1.9, 2.0], [3.0, 0.6], [-2.2, 0.6], [0.5, 0.9]];

/**
 * Step 270 (Elliott's choice): what a berry source is made of: fruit trees heavy with fruit round a clearing, low bushes
 * between them (palms where the land's own fruit grows on palms). `held`: a Storehouse stands in the clearing: its bushes
 * stand under the arbour and the trees go on round the building. Pure, for tests.
 */
export function groveRows(terrain: number, seed: number, held: boolean): GroveRow[] {
  const own = GROVE_LOOKS[terrain] ?? GROVE_LOOKS[0], palm = own.fruit === 'bunch', warm = terrain === 2 || terrain === 3 || terrain === 4;
  const main = warm ? GOLD : RED, side = warm ? RED : GOLD, trees: P2[] = [], low: P2[] = [];
  // (The way in at the front stays free, and with a Storehouse the side where its market grows.)
  const free = ([x, z]: P2): boolean => (held ? !(z > 0 && Math.abs(x) < 4) && !(x > 5 && z > -5) && Math.max(Math.abs(x), Math.abs(z)) > 9 : !(z > 0 && Math.abs(x) < 1.6));
  for (let k = 0; k < (held ? 8 : 9); k++) {
    const a = 0.7 + ((k + 0.3 * hash(k + seed)) / (held ? 8 : 9)) * Math.PI * 2, r = held ? 10.8 + hash(k * 3 + seed) : k % 2 ? 6.2 : 9.4;
    trees.push([Math.sin(a) * r, Math.cos(a) * r]);
  }
  const stand = trees.filter(free);
  for (let k = 0; k < 400 && low.length < (held ? 9 : 12); k++) {
    const a = hash(seed + k * 1.3) * Math.PI * 2, r = held ? 9.2 + 2.6 * hash(seed + k * 2.7) : Math.sqrt(10 + 100 * hash(seed + k * 2.7)), p: P2 = [Math.cos(a) * r, Math.sin(a) * r];
    if (free(p) && stand.every((t) => Math.hypot(t[0] - p[0], t[1] - p[1]) > 1.8) && low.every((t) => Math.hypot(t[0] - p[0], t[1] - p[1]) > 2.1)) low.push(p);
  }
  const T = own.tint, rows: GroveRow[] = palm ? [{ look: own, at: stand }]
    : STEMS.map(([dx, dz, lift]) => ({ look: plant(own, { leaf: 1.55, lift, r: 0.125, n: 30, colours: main, tint: T }), at: stand.map(([x, z], k): P2 => { const c = Math.cos(k * 2.1), q = Math.sin(k * 2.1); return [x + dx * c - dz * q, z + dx * q + dz * c]; }) }));
  rows.push({ look: plant(own, { leaf: 1.5, lift: 0, r: 0.11, n: 34, colours: side, tint: T }), at: low });
  if (held) [RED, BLACK, GOLD].forEach((colours, k) => rows.push({ look: plant(own, { leaf: 1.7 - 0.1 * k, lift: 0, r: 0.105, n: 40, colours, tint: T }), at: COURT_BUSHES.filter((_, n) => n % 3 === k) }));
  return rows.filter((q) => q.at.length);
}

/** Beyond this from the camera a grove is not drawn (m); from FINE on it has fewer, larger and simpler fruit. */
const REACH = 230, FINE = 48;
const smooth = (x: number): number => x * x * (3 - 2 * x);
function hash(x: number): number {
  const s = Math.sin(x * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * One plant in its own frame (y up, metres): leaf cards as corner lists and the fruit's places, seeded. Pure, for tests.
 * Fruit is listed in the order it is picked from the back: the first n of the list hang on a plant with n left.
 */
export function plantShape(look: GroveLook, layers: readonly { layer: number; aspect: number }[], seed: number): { cards: { p: V3[]; n: V3[]; layer: number }[]; fruit: V3[]; size: number } {
  const size = 0.88 + 0.26 * hash(seed + 1);
  const h = look.leaf * size, lift = look.lift * size;
  const cards: { p: V3[]; n: V3[]; layer: number }[] = [];
  const palm = look.fruit === 'bunch';
  const count = palm ? 4 : look.leaf < 1.3 ? 6 : 7;
  for (let k = 0; k < count; k++) {
    const c = layers[Math.floor(hash(seed + 3.1 * k) * layers.length * 0.999)];
    // Cards through the middle first, then smaller ones leaning out all round, so it is full from every side and above.
    const inner = k < 3;
    const a = palm ? (k / count) * Math.PI + hash(seed) : inner ? (k / 3) * Math.PI + hash(seed) : ((k - 3) / (count - 3)) * Math.PI * 2 + hash(seed + 2);
    const s = inner || palm ? 1 : 0.78;
    const ch = h * s * (0.9 + 0.2 * hash(seed + k * 7.7)), w = Math.min(ch * c.aspect, look.leaf * 1.9);
    const lean = inner || palm ? 0 : 0.42;
    const out = inner || palm ? 0 : 0.3 * look.leaf * size;
    // Along the card (x), out of it (z).
    const ax: V3 = [Math.cos(a), 0, Math.sin(a)], az: V3 = [-Math.sin(a), 0, Math.cos(a)];
    const at = (u: number, v: number): V3 => {
      const x = (u - 0.5) * w, y = v * ch * Math.cos(lean), z = out + v * ch * Math.sin(lean);
      return [ax[0] * x + az[0] * z, lift - (palm ? 0.35 * size : 0.04) + y, ax[2] * x + az[2] * z];
    };
    const p: V3[] = [at(0, 0), at(1, 0), at(0, 1), at(1, 1)];
    // Lit like a round bush, not like flat cards: normals lean away from its middle and up.
    const n = p.map((q): V3 => {
      const v: V3 = [q[0] * 0.8, Math.max(0.2, (q[1] - lift) * 0.5) + look.leaf * 0.5, q[2] * 0.8];
      const l = Math.hypot(...v);
      return [v[0] / l, v[1] / l, v[2] / l];
    });
    cards.push({ p, n, layer: c.layer });
  }
  const fruit: V3[] = [];
  const N0 = look.n;
  for (let k = 0; k < N0; k++) {
    const r1 = hash(seed + k * 1.7 + 11), r2 = hash(seed + k * 2.9 + 23), r3 = hash(seed + k * 4.3 + 37);
    if (look.fruit === 'ground') {
      const a = (k / N0) * Math.PI * 2 + r1 * 0.7, d = 0.38 + 0.42 * r2;
      fruit.push([Math.cos(a) * d, look.r * 0.62, Math.sin(a) * d]);
    } else if (look.fruit === 'bunch') {
      const b = k % 3, a = (b / 3) * Math.PI * 2 + hash(seed + 5) * 6, i = Math.floor(k / 3) / (N0 / 3);
      const wide = Math.sin(Math.PI * Math.min(1, i + 0.12)) * look.r * 2;
      fruit.push([Math.cos(a) * 0.34 + (r1 - 0.5) * wide, lift + 0.05 - i * look.r * 9, Math.sin(a) * 0.34 + (r2 - 0.5) * wide]);
    } else {
      // Over the outside of the leaves: more on the sides than on top.
      const a = k * 2.39996 + r1, up = 0.22 + 0.72 * r2, rr = Math.sqrt(Math.max(0, 1 - (2 * up - 1) ** 2)) * (0.38 + 0.1 * r3) * Math.min(1.25, look.leaf);
      fruit.push([Math.cos(a) * rr, lift + up * h * 0.92, Math.sin(a) * rr]);
    }
  }
  return { cards, fruit, size };
}

/** Fruit left on a grove drawn with n, of `max` baskets with `food` left (a little always hangs while there is a basket). */
export function fruitShown(n: number, food: number, max: number): number {
  return food <= 0 ? 0 : Math.max(1, Math.round(n * smooth(Math.min(1, 0.12 + 0.88 * (food / max)))));
}

interface Drawn {
  g: Grove;
  up: THREE.Vector3;
  group: THREE.Group;
  leaves: THREE.Mesh;
  fruit: THREE.InstancedMesh;
  /** The same, for further off. */
  rough: THREE.InstancedMesh;
  n: number;
  held: boolean;
  /** Each plant's place (unit directions). */
  at: THREE.Vector3[];
  /** The ground under each plant when it was last built (m). */
  lay: number[];
  /** Step 182: its leaves as balls (world), for the line round it, and how often it has been built. */
  balls: number[];
  built: number;
}

/**
 * Step 144: the food groves drawn (render only; the rules place them, src/sim/food.ts): each terrain's own plant, made of
 * the plant cards the undergrowth uses, a trunk where it needs one, and fruit that thins out as baskets are picked and
 * comes back as they grow. Rebuilt where a land spell moves the ground under them.
 */
export class GroveView {
  readonly group = new THREE.Group();
  private readonly drawn: Drawn[] = [];
  private readonly leafMat: THREE.MeshStandardNodeMaterial;
  private readonly trunkMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0, vertexColors: true });
  private readonly fruitMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.45, metalness: 0 });
  private readonly ball = new THREE.IcosahedronGeometry(1, 1);
  private readonly lump = new THREE.IcosahedronGeometry(1.6, 0);
  private readonly layers = new Map<string, { layer: number; aspect: number }>();
  private check = 0;
  /** Tools: every grove drawn as this terrain's (-1: its own). */
  private as = -1;
  private sample: Pick<Drawn, 'group'> | null;
  private builds = 0;

  constructor(private readonly food: Food, plants: PlantTextures, private readonly ground: (x: number, y: number, z: number) => number,
    private readonly frame: (g: Grove) => SourceFrame, private readonly held: (g: Grove) => boolean, private readonly wood: { readonly count: number; readonly pos: ArrayLike<number> } | null = null) {
    this.group.name = 'groves';
    for (const c of plants.manifest.cards) this.layers.set(c.name, c);
    const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.8, metalness: 0, alphaTest: 0.4 });
    const col: N = texture(plants.colour, uv()).depth(int(varying(attribute('gLayer', 'float')).add(0.5)));
    // (Darker low down and inside, as light falls through leaves.)
    mat.colorNode = col.rgb.mul(varying(attribute('gTint', 'vec3')));
    mat.opacityNode = col.a;
    const top: N = attribute('gSway', 'float'), ph: N = positionWorld.x.mul(0.7).add(positionWorld.z.mul(0.9));
    const sway: N = sin(seaTime.mul(1.4).add(ph)).mul(0.035).add(sin(seaTime.mul(2.9).add(ph.mul(1.9))).mul(0.014)).mul(top);
    mat.positionNode = positionLocal.add(vec3(sway, sway.mul(0.3), sway.mul(0.7)));
    mat.normalNode = transformNormalToView(normalize(mix(normalize(positionWorld), varying(attribute('normal', 'vec3')), float(0.75))));
    mat.userData.solid = (col.a as N).greaterThan(0.4); // (cutDepth.ts)
    mat.name = 'grove-leaves';
    this.leafMat = mat;
    this.trunkMat.name = 'grove-trunks';
    this.fruitMat.name = 'grove-fruit';
    // Step 182: the trunks and the fruit of the grove under the cursor are in the outline mask (its leaves: hoverShape.ts).
    for (const m of [this.trunkMat, this.fruitMat]) m.mrtNode = outlineMask((userData as N)('hl', 'float'));
    // One plant out of sight until the match has its groves, so the shaders are ready with the rest (warmPipelines).
    this.sample = this.make([{ look: plant(GROVE_LOOKS[0], { lift: 1, n: 3 }), at: [new THREE.Vector3(0, 1, 0)] }], 17.3);
    this.sample.group.visible = false;
  }

  private build(g: Grove): Omit<Drawn, 'g' | 'up'> {
    if (g.kind !== BERRIES) return this.make([], 0);
    const held = this.held(g), F = this.frame(g), W = this.wood, near: THREE.Vector3[] = [];
    for (let k = 0; W && k < W.count; k++) {
      const v = new THREE.Vector3(W.pos[k * 3], W.pos[k * 3 + 1], W.pos[k * 3 + 2]).normalize();
      if (v.distanceTo(F.up) * R < 16) near.push(v);
    }
    // (Not in the water, nor through a tree of the wood.)
    const rows = groveRows(this.as >= 0 ? this.as : g.terrain, g.id, held).map((q) => ({ look: q.look, at: q.at.map(([x, z]) => F.dir(x, z)).filter((d) => this.ground(d.x, d.y, d.z) > 0.25 && near.every((t) => t.distanceTo(d) * R > 1.4)) }));
    return { ...this.make(rows, g.id * 17.3), held };
  }

  private make(rows: readonly { look: GroveLook; at: readonly THREE.Vector3[] }[], from: number): Omit<Drawn, 'g' | 'up'> {
    const group = new THREE.Group();
    group.name = 'grove';
    const pos: number[] = [], nor: number[] = [], uvs: number[] = [], lay: number[] = [], tint: number[] = [], sway: number[] = [], idx: number[] = [];
    const trunks: THREE.BufferGeometry[] = [];
    const spots: { m: THREE.Matrix4; c: THREE.Color; k: number }[] = [];
    const lays: number[] = [];
    const balls: number[] = [];
    const up = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), foot = new THREE.Vector3(), q = new THREE.Quaternion(), v = new THREE.Vector3();
    const frame = new THREE.Matrix4();
    const places = rows.flatMap(({ look, at }) => at.map((p) => ({ look, p, k: 1, layers: look.cards.map((c) => this.layers.get(c)!).filter(Boolean) })));
    places.forEach((pl, i) => {
      const { look, layers } = pl, T = look.tint ?? [1, 1, 1];
      up.copy(pl.p);
      const h = this.ground(up.x, up.y, up.z);
      lays.push(h);
      e1.set(0, 0, 1).cross(up);
      if (e1.lengthSq() < 1e-6) e1.set(1, 0, 0).cross(up);
      e1.normalize();
      // (A right-handed frame: x = e1, y = up, z = e1 x up.)
      e2.crossVectors(e1, up);
      foot.copy(up).multiplyScalar(R + h);
      frame.makeBasis(e1, up, e2).setPosition(foot);
      const seed = from + i * 5.7;
      const s = plantShape(look, layers, seed);
      for (const c of s.cards) {
        const b = pos.length / 3;
        cardBalls(c.p.map((p) => v.set(p[0] * pl.k, p[1] * pl.k, p[2] * pl.k).applyMatrix4(frame).toArray()), balls, 0.45);
        c.p.forEach((p, j) => {
          v.set(p[0] * pl.k, p[1] * pl.k, p[2] * pl.k).applyMatrix4(frame);
          pos.push(v.x, v.y, v.z);
          v.set(c.n[j][0], c.n[j][1], c.n[j][2]).transformDirection(frame);
          nor.push(v.x, v.y, v.z);
          uvs.push(j & 1, 1 - (j >> 1)); // (the card sheets' first row is their top)
          lay.push(c.layer);
          const d = (j >> 1 ? 1.02 : 0.68) * (0.9 + 0.2 * hash(seed + 9));
          tint.push(T[0] * d, T[1] * d, T[2] * d);
          sway.push(j >> 1);
        });
        idx.push(b, b + 1, b + 3, b, b + 3, b + 2);
      }
      if (look.lift > 0.3) {
        const len = look.lift * s.size * pl.k + 0.5, r0 = look.fruit === 'bunch' ? 0.17 : 0.1;
        const t = new THREE.CylinderGeometry(r0 * 0.72, r0, len, 8, 6);
        t.translate(0, len / 2 - 0.25, 0);
        const P = t.attributes.position as THREE.BufferAttribute, col = new Float32Array(P.count * 3);
        for (let j = 0; j < P.count; j++) {
          // Rough bark: rings on a palm, a crooked stem on the rest.
          const y = P.getY(j), k = 1 + (look.fruit === 'bunch' ? 0.12 * ((j / 9) & 1) : 0.14 * (hash(seed + j) - 0.5));
          P.setXYZ(j, P.getX(j) * k + 0.05 * Math.sin(y * 2.1 + seed), y, P.getZ(j) * k + 0.05 * Math.cos(y * 1.7 + seed));
          const d = 0.75 + 0.4 * hash(seed + j * 1.3);
          col.set([0.2 * d, 0.14 * d, 0.09 * d], j * 3);
        }
        t.setAttribute('color', new THREE.BufferAttribute(col, 3));
        t.computeVertexNormals();
        t.applyMatrix4(frame);
        trunks.push(t);
      }
      s.fruit.forEach((f, j) => {
        const r = look.r * (0.82 + 0.36 * hash(seed + j * 6.1));
        q.setFromAxisAngle(v.set(hash(seed + j) - 0.5, 0.2, hash(seed + j * 2) - 0.5).normalize(), look.fruit === 'ground' ? 1.2 : 0.5 * hash(seed + j * 3));
        const m = new THREE.Matrix4().compose(new THREE.Vector3(f[0] * pl.k, f[1] * pl.k, f[2] * pl.k), q, new THREE.Vector3(r, r * (look.long ?? 1), r)).premultiply(frame);
        const c = new THREE.Color(look.colours[Math.floor(hash(seed + j * 8.3) * look.colours.length * 0.999)]);
        // (Mixed over the whole grove, so it thins out evenly; some of every plant's first.)
        spots.push({ m, c, k: hash(seed * 1.9 + j * 3.7) });
      });
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('gLayer', new THREE.Float32BufferAttribute(lay, 1));
    geo.setAttribute('gTint', new THREE.Float32BufferAttribute(tint, 3));
    geo.setAttribute('gSway', new THREE.Float32BufferAttribute(sway, 1));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const leaves = cutDepth(new THREE.Mesh(geo, this.leafMat), this.leafMat.userData.solid);
    leaves.name = 'grove-leaves';
    leaves.castShadow = true;
    leaves.receiveShadow = true;
    group.add(leaves);
    if (trunks.length) {
      const t = new THREE.Mesh(mergeGeometries(trunks)!, this.trunkMat);
      for (const x of trunks) x.dispose();
      t.name = 'grove-trunks';
      t.castShadow = true;
      t.receiveShadow = true;
      group.add(t);
    }
    spots.sort((a, b) => a.k - b.k);
    const fruit = new THREE.InstancedMesh(this.ball, this.fruitMat, spots.length);
    fruit.name = 'grove-fruit';
    spots.forEach((s, j) => {
      fruit.setMatrixAt(j, s.m);
      fruit.setColorAt(j, s.c);
    });
    fruit.receiveShadow = true;
    fruit.computeBoundingSphere();
    const rough = new THREE.InstancedMesh(this.lump, this.fruitMat, 1);
    rough.name = 'grove-fruit-far';
    if (spots.length) { rough.instanceMatrix = fruit.instanceMatrix; rough.instanceColor = fruit.instanceColor; }
    rough.receiveShadow = true;
    rough.boundingSphere = fruit.boundingSphere;
    rough.visible = false;
    group.add(fruit, rough);
    if (!places.length) group.clear();
    for (const o of group.children) o.userData.hl = 0;
    this.group.add(group);
    return { group, leaves, fruit, rough, n: spots.length, held: false, at: places.map((q) => q.p), lay: lays, balls, built: this.builds++ };
  }

  private add(g: Grove): Drawn {
    return { ...this.build(g), g, up: new THREE.Vector3(g.p[0], g.p[1], g.p[2]).normalize() };
  }

  private drop(d: Pick<Drawn, 'group'>): void {
    this.group.remove(d.group);
    d.group.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
      else if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
  }

  private readonly v = new THREE.Vector3();
  private seen = -1;

  /** Each frame: far groves off, the fruit as the rules count it; one grove a frame has its ground looked at. */
  update(camera: THREE.Vector3): void {
    if (this.drawn.length < this.food.groves.length) {
      if (this.sample) this.drop(this.sample);
      this.sample = null;
      // (One a frame: no long frame as the match begins.)
      this.drawn.push(this.add(this.food.groves[this.drawn.length]));
      this.seen = -1;
    }
    if (!this.drawn.length) return;
    const bare = this.seen !== this.food.version;
    this.seen = this.food.version;
    for (const d of this.drawn) {
      const far = this.v.copy(d.up).multiplyScalar(R).distanceTo(camera), n = d.g.bare ? 0 : d.n;
      d.group.visible = d.n > 0 && far < REACH;
      d.fruit.visible = n > 0 && far < FINE;
      d.rough.visible = n > 0 && far >= FINE;
      if (bare) { d.fruit.count = n; d.rough.count = Math.ceil(n * 0.36); }
    }
    const i = this.check++ % this.drawn.length, d = this.drawn[i];
    if (d.g.kind !== BERRIES) return;
    if (d.held === this.held(d.g) && d.at.every((p, k) => Math.abs(this.ground(p.x, p.y, p.z) - d.lay[k]) < 0.04)) return;
    this.drop(d);
    this.drawn[i] = this.add(d.g);
    this.seen = -1;
  }

  /** Step 182: the grove under the cursor (null: none): what the line goes round, or null when it is not drawn. */
  hover(g: Grove | null): HoverTarget | null {
    let on: Drawn | null = null;
    for (const d of this.drawn) {
      const hl = d.g.id === g?.id && d.group.visible;
      if (hl) on = d;
      for (const o of d.group.children) o.userData.hl = hl ? 1 : 0;
    }
    if (!on) return null;
    const d = on;
    return { key: `g${d.g.id}:${d.built}`, m: this.still, balls: () => d.balls, trunk: () => null };
  }
  private readonly still = new THREE.Matrix4();

  showAs(terrain: number): void {
    this.as = terrain;
    for (const d of this.drawn.splice(0)) this.drop(d);
  }

  get count(): number {
    return this.drawn.length;
  }
}
