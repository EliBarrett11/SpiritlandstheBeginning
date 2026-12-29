import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, float, int, mix, normalize, positionLocal, positionWorld, sin, texture, transformNormalToView, userData, uv, varying, vec3 } from 'three/tsl';
import { cardBalls, type HoverTarget } from './hoverShape';
import { outlineMask } from './post';
import { R } from './terrainMath';
import { seaTime } from './sea';
import type { PlantTextures } from './groundcover';
import type { Food, Grove } from '../sim/food';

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
  { name: 'Berry thickets', cards: ['leafy-shrub', 'berry-shrub'], leaf: 1.9, lift: 0, fruit: 'bush', r: 0.062, n: 34, colours: [0xa3121c, 0x8a0f2a, 0xb8231a] },
  { name: 'Date palms', cards: ['young-palm'], leaf: 2.6, lift: 2.3, fruit: 'bunch', r: 0.065, n: 42, colours: [0x8f4a14, 0xa8621c, 0x6e3510], long: 1.5 },
  { name: 'Jungle fruit', cards: ['leafy-shrub', 'elephant-ear'], leaf: 2.2, lift: 0.7, fruit: 'bush', r: 0.11, n: 20, colours: [0xe07a12, 0xd8520f, 0xe39a1c] },
  { name: 'Wild melons', cards: ['bog-creeper', 'beach-creeper'], leaf: 1.15, lift: 0, fruit: 'ground', r: 0.21, n: 9, colours: [0x7f9a2e, 0x9aa63a, 0xb8a23c], long: 1.25 },
  { name: 'Cloudberries', cards: ['bearberry', 'dwarf-birch'], leaf: 0.95, lift: 0, fruit: 'bush', r: 0.055, n: 40, colours: [0xe58a1c, 0xeba33a, 0xd9661a] },
  { name: 'Marsh roots', cards: ['arrow-leaf'], leaf: 1.5, lift: 0, fruit: 'ground', r: 0.13, n: 9, colours: [0xc9b48e, 0xb58ea0, 0xd6c6a4], long: 1.5 },
  { name: 'Ashfigs', cards: ['ash-shrub', 'leafy-shrub'], leaf: 1.9, lift: 0.4, fruit: 'bush', r: 0.075, n: 28, colours: [0x3a1736, 0x54203f, 0x2a1230], long: 1.2, tint: [0.72, 0.68, 0.62] },
  { name: 'Nut trees', cards: ['berry-shrub', 'red-huckleberry'], leaf: 2.3, lift: 1.1, fruit: 'bush', r: 0.06, n: 36, colours: [0x8a5a24, 0xa8743a, 0x6e4318] },
  { name: 'Cragberries', cards: ['bilberry', 'leafy-shrub'], leaf: 1.15, lift: 0, fruit: 'bush', r: 0.055, n: 38, colours: [0xb01226, 0x8f0e30, 0xc7302a] },
  { name: 'Palm fruit', cards: ['young-palm'], leaf: 2.7, lift: 1.6, fruit: 'bunch', r: 0.1, n: 21, colours: [0xd9741a, 0xb84a14, 0xe0962a] },
];

/** Beyond this from the camera a grove is not drawn (m). */
const REACH = 230;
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
  n: number;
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
  private readonly layers = new Map<string, { layer: number; aspect: number }>();
  private check = 0;
  /** Tools: every grove drawn as this terrain's (-1: its own). */
  private as = -1;
  private sample: Drawn | null;
  private builds = 0;

  constructor(private readonly food: Food, plants: PlantTextures, private readonly ground: (x: number, y: number, z: number) => number) {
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
    mat.name = 'grove-leaves';
    this.leafMat = mat;
    this.trunkMat.name = 'grove-trunks';
    this.fruitMat.name = 'grove-fruit';
    // Step 182: the trunks and the fruit of the grove under the cursor are in the outline mask (its leaves: hoverShape.ts).
    for (const m of [this.trunkMat, this.fruitMat]) m.mrtNode = outlineMask((userData as N)('hl', 'float'));
    // One plant out of sight until the match has its groves, so the shaders are ready with the rest (warmPipelines).
    this.sample = this.build({ id: 1, owner: -1, p: [0, 1, 0], point: 0, terrain: 1, max: 1, growTicks: 1, plants: [], pickers: [], food: 1, grow: 0, bare: false });
    this.sample.group.visible = false;
  }

  private build(g: Grove): Drawn {
    const look = GROVE_LOOKS[this.as >= 0 ? this.as : g.terrain] ?? GROVE_LOOKS[0];
    const layers = look.cards.map((c) => this.layers.get(c)!).filter(Boolean);
    const group = new THREE.Group();
    group.name = `grove ${look.name}`;
    const pos: number[] = [], nor: number[] = [], uvs: number[] = [], lay: number[] = [], tint: number[] = [], sway: number[] = [], idx: number[] = [];
    const trunks: THREE.BufferGeometry[] = [];
    const spots: { m: THREE.Matrix4; c: THREE.Color; k: number }[] = [];
    const lays: number[] = [];
    const balls: number[] = [];
    const up = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), foot = new THREE.Vector3(), q = new THREE.Quaternion(), v = new THREE.Vector3();
    const frame = new THREE.Matrix4();
    const T = look.tint ?? [1, 1, 1];
    // The plants the pickers work at, and small ones filling the middle.
    const places: { p: readonly number[]; k: number }[] = [...g.plants.map((p) => ({ p: p.p as readonly number[], k: 1 })), { p: g.p, k: 1.12 }];
    places.forEach((pl, i) => {
      up.set(pl.p[0], pl.p[1], pl.p[2]).normalize();
      const h = this.ground(up.x, up.y, up.z);
      lays.push(h);
      e1.set(0, 0, 1).cross(up);
      if (e1.lengthSq() < 1e-6) e1.set(1, 0, 0).cross(up);
      e1.normalize();
      // (A right-handed frame: x = e1, y = up, z = e1 x up.)
      e2.crossVectors(e1, up);
      foot.copy(up).multiplyScalar(R + h);
      frame.makeBasis(e1, up, e2).setPosition(foot);
      const seed = g.id * 17.3 + i * 5.7;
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
    const leaves = new THREE.Mesh(geo, this.leafMat);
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
    fruit.count = fruitShown(spots.length, g.food, g.max);
    group.add(fruit);
    for (const o of group.children) o.userData.hl = 0;
    this.group.add(group);
    return { g, up: new THREE.Vector3(g.p[0], g.p[1], g.p[2]).normalize(), group, leaves, fruit, n: spots.length, lay: lays, balls, built: this.builds++ };
  }

  private drop(d: Drawn): void {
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
      this.drawn.push(this.build(this.food.groves[this.drawn.length]));
      this.seen = -1;
    }
    if (!this.drawn.length) return;
    for (const d of this.drawn) d.group.visible = this.v.copy(d.up).multiplyScalar(R).distanceTo(camera) < REACH;
    if (this.seen !== this.food.version) {
      this.seen = this.food.version;
      for (const d of this.drawn) {
        const n = fruitShown(d.n, d.g.food, d.g.max);
        if (n !== d.fruit.count) d.fruit.count = n;
      }
    }
    const i = this.check++ % this.drawn.length, d = this.drawn[i];
    const at = [...d.g.plants.map((p) => p.p), d.g.p];
    for (let k = 0; k < at.length; k++) {
      this.v.set(at[k][0], at[k][1], at[k][2]).normalize();
      if (Math.abs(this.ground(this.v.x, this.v.y, this.v.z) - d.lay[k]) < 0.04) continue;
      this.drop(d);
      this.drawn[i] = this.build(d.g);
      this.seen = -1;
      return;
    }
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
