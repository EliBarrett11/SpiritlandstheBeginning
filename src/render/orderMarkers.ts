import * as THREE from 'three/webgpu';
import { length, smoothstep, uniform, uv } from 'three/tsl';
import type { World } from '../sim';
import { HEAP_ID, HERD_ID, type Route } from '../sim/food';
import { ORDER_AMOVE, ORDER_ATTACK, ORDER_BUILD, ORDER_CHOP, ORDER_GATHER, ORDER_GUARD, ORDER_MOVE, ORDER_STAY, ORDER_TRAIN, type QueuedOrder, type Unit } from '../sim/units';
import { CUTOUT_LAYER, type TreeView } from './trees';
import { R } from './terrainMath';

/**
 * Step 9a, order markers: a gentle warm ring round the foot of a tree when it is ordered chopped (fading over 2 s),
 * and, while Shift is held, each selected Kin's orders as small ground markers joined by a faint line (the Kin, its
 * current order, then the queued ones in turn). All buffers are made once; nothing is allocated per frame.
 */
const MAX_DOTS = 256;
const MAX_SEG = 512;
const TREE_RING_S = 2;

export class OrderMarkers {
  readonly group = new THREE.Group();
  private readonly treeRing: THREE.Mesh;
  private readonly treeOpacity = uniform(0);
  private treeT = 9;
  private readonly dots: THREE.InstancedMesh;
  private readonly lines: THREE.LineSegments;
  private readonly linePos: Float32Array;
  private readonly _m = new THREE.Matrix4();
  private readonly _q = new THREE.Quaternion();
  private readonly _p = new THREE.Vector3();
  private readonly _a = new THREE.Vector3();
  private readonly _b = new THREE.Vector3();
  private readonly _s = new THREE.Vector3(1, 1, 1);
  private readonly _y = new THREE.Vector3(0, 1, 0);

  constructor(
    private readonly trees: TreeView,
    private readonly ground: (x: number, y: number, z: number) => number,
  ) {
    const soft = (inner: number, outer: number, k: any): THREE.MeshBasicNodeMaterial => {
      const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, color: 0xf2dcae });
      const rr = length(uv().sub(0.5)).mul(2);
      m.opacityNode = smoothstep(inner - 0.1, inner + 0.06, rr).mul(smoothstep(1, outer, rr)).mul(k);
      m.polygonOffset = true;
      m.polygonOffsetFactor = -4;
      m.polygonOffsetUnits = -4;
      return m;
    };
    const ringG = new THREE.RingGeometry(0.75, 1.25, 48, 1);
    ringG.rotateX(-Math.PI / 2);
    const ringM = soft(0.62, 0.8, this.treeOpacity);
    this.treeRing = new THREE.Mesh(ringG, ringM);
    this.treeRing.visible = false;
    this.treeRing.layers.set(CUTOUT_LAYER);
    this.treeRing.name = 'order-tree';
    const dotG = new THREE.RingGeometry(0.12, 0.3, 24, 1);
    dotG.rotateX(-Math.PI / 2);
    const dotM = soft(0.42, 0.7, 0.75);
    this.dots = new THREE.InstancedMesh(dotG, dotM, MAX_DOTS);
    this.dots.count = 0;
    this.dots.frustumCulled = false;
    this.dots.layers.set(CUTOUT_LAYER);
    this.dots.name = 'order-queue';
    this.linePos = new Float32Array(MAX_SEG * 6);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(this.linePos, 3).setUsage(THREE.DynamicDrawUsage));
    lg.setDrawRange(0, 0);
    this.lines = new THREE.LineSegments(lg, new THREE.LineBasicNodeMaterial({ color: 0xf2dcae, transparent: true, opacity: 0.32, depthWrite: false }));
    this.lines.frustumCulled = false;
    this.lines.layers.set(CUTOUT_LAYER);
    this.lines.name = 'order-lines';
    this.group.add(this.treeRing, this.dots, this.lines);
  }

  /** The gentle ring round an ordered tree. */
  markTree(k: number): void {
    const M = this.trees.placedMatrix(k, this._m);
    this._p.setFromMatrixPosition(M);
    const up = this._a.copy(this._p).normalize();
    this.treeRing.position.copy(up).multiplyScalar(R + this.ground(up.x, up.y, up.z) + 0.05);
    this.treeRing.quaternion.setFromUnitVectors(this._y, up);
    this.treeT = 0;
    this.treeRing.visible = true;
  }

  /** A ground point (world) from rules units (any length direction). */
  private at(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    out.set(x, y, z).normalize();
    return out.multiplyScalar(R + this.ground(out.x, out.y, out.z) + 0.06);
  }

  private treeAt(k: number, out: THREE.Vector3): THREE.Vector3 {
    out.setFromMatrixPosition(this.trees.placedMatrix(k, this._m));
    return this.at(out.x, out.y, out.z, out);
  }

  private nDots = 0;
  private nSeg = 0;

  private dot(p: THREE.Vector3): void {
    if (this.nDots >= MAX_DOTS) return;
    this._q.setFromUnitVectors(this._y, this._b.copy(p).normalize());
    this._m.compose(p, this._q, this._s);
    this.dots.setMatrixAt(this.nDots++, this._m);
  }

  private seg(a: THREE.Vector3, b: THREE.Vector3): void {
    if (this.nSeg >= MAX_SEG) return;
    const o = this.nSeg++ * 6;
    this.linePos[o] = a.x;
    this.linePos[o + 1] = a.y;
    this.linePos[o + 2] = a.z;
    this.linePos[o + 3] = b.x;
    this.linePos[o + 4] = b.y;
    this.linePos[o + 5] = b.z;
  }

  /** Per frame: the tree ring's fade; the queued orders of the selected Kin while Shift is held. */
  update(world: World, selected: ReadonlySet<number>, shift: boolean, dt: number, store = 0): void {
    this.treeT += dt;
    this.treeRing.visible = this.treeT < TREE_RING_S;
    if (this.treeRing.visible) {
      const t = this.treeT / TREE_RING_S;
      this.treeOpacity.value = 0.6 * (1 - t * t) * (0.85 + 0.15 * Math.cos(this.treeT * 6));
    }
    this.nDots = 0;
    this.nSeg = 0;
    if (shift && selected.size) {
      const a = this._a, b = this._p;
      for (const u of world.units.list) {
        if (!selected.has(u.id)) continue;
        if (u.order !== ORDER_MOVE && u.order !== ORDER_CHOP && u.order !== ORDER_AMOVE && u.order !== ORDER_GATHER && !u.queue.length) continue;
        this.at(u.p[0], u.p[1], u.p[2], a);
        if (this.current(world, u, b)) {
          this.seg(a, b);
          this.dot(b);
          a.copy(b);
        }
        for (const o of u.queue) {
          if (!this.place(world, u, o, b)) continue;
          this.seg(a, b);
          this.dot(b);
          a.copy(b);
        }
      }
    }
    // Step 102: the beat of each selected patrol, always shown.
    if (selected.size)
      for (const u of world.units.list) {
        if (!u.patrol || !selected.has(u.id)) continue;
        this.at(u.patrol[0], u.patrol[1], u.patrol[2], this._a);
        this.at(u.post[0], u.post[1], u.post[2], this._p);
        this.seg(this._a, this._p);
        this.dot(this._a);
        this.dot(this._p);
      }
    // Step 148: the carriers' routes from and to the selected Storehouse, laid along the ground.
    if (store)
      for (const r of world.units.food.routes.values()) if (r.from === store || r.to === store) this.route(world, r);
    this.dots.count = this.nDots;
    if (this.nDots) this.dots.instanceMatrix.needsUpdate = true;
    const g = this.lines.geometry;
    g.setDrawRange(0, this.nSeg * 2);
    if (this.nSeg) {
      const attr = g.getAttribute('position') as THREE.BufferAttribute;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, this.nSeg * 6);
      attr.needsUpdate = true;
    }
    this.lines.visible = this.nSeg > 0;
    this.dots.visible = this.nDots > 0;
  }

  private route(world: World, r: Route): void {
    const stores = world.units.stores[r.village] ?? [];
    const from = stores.find((s) => s.id === r.from)?.drop, to = stores.find((s) => s.id === r.to)?.drop;
    if (!from || !to) return;
    const a = this._a, b = this._p, l0 = Math.hypot(from[0], from[1], from[2]), l1 = Math.hypot(to[0], to[1], to[2]);
    const n = Math.max(2, Math.min(96, Math.ceil((Math.hypot(from[0] / l0 - to[0] / l1, from[1] / l0 - to[1] / l1, from[2] / l0 - to[2] / l1) * R) / 2)));
    // Dots walk along it, the way the goods go.
    const walk = Math.floor(performance.now() / 160) % 6;
    this.at(from[0], from[1], from[2], a);
    this.dot(a);
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      this.at((from[0] / l0) * (1 - t) + (to[0] / l1) * t, (from[1] / l0) * (1 - t) + (to[1] / l1) * t, (from[2] / l0) * (1 - t) + (to[2] / l1) * t, b);
      this.seg(a, b);
      if (k === n || k % 6 === walk) this.dot(b);
      a.copy(b);
    }
  }

  private building(world: World, id: number, out: THREE.Vector3): boolean {
    const b = world.units.building(id);
    if (!b) return false;
    const c = world.units.info(b).c;
    this.at(c[0], c[1], c[2], out);
    return true;
  }

  /** Step 102: where a queued order takes a unit; false when it has no place on the ground. */
  private place(world: World, u: Unit, o: QueuedOrder, out: THREE.Vector3): boolean {
    if (o.kind === 'move') return !!this.at(o.target[0], o.target[1], o.target[2], out);
    if (o.kind === 'chop') return !!this.treeAt(o.tree, out);
    const c = o.cmd as { target?: readonly number[]; site?: number; lodge?: number; tower?: number; building?: number; unit?: number; grove?: number; kind: string };
    if (c.target) return !!this.at(c.target[0], c.target[1], c.target[2], out);
    const id = c.site ?? c.lodge ?? c.tower ?? c.building;
    if (id) return this.building(world, id, out);
    const grove = c.grove ? world.units.food.grove(c.grove) ?? world.units.food.herds.herd(c.grove - HERD_ID) ?? world.units.food.heap(c.grove - HEAP_ID) : undefined;
    if (grove) return !!this.at(grove.p[0], grove.p[1], grove.p[2], out);
    if (c.unit) {
      const foe = world.units.byId(c.unit);
      return !!foe && !!this.at(foe.p[0], foe.p[1], foe.p[2], out);
    }
    const circle = c.kind === 'pray' ? world.units.circleCentreOf(u.village) : null;
    return !!circle && !!this.at(circle[0], circle[1], circle[2], out);
  }

  private current(world: World, u: Unit, out: THREE.Vector3): boolean {
    if (u.order === ORDER_MOVE) return !!this.at(u.target[0], u.target[1], u.target[2], out);
    if (u.order === ORDER_CHOP && u.tree >= 0) return !!this.treeAt(u.tree, out);
    const grove = u.order === ORDER_GATHER ? world.units.food.grove(u.grove) ?? world.units.huntOf(u) ?? world.units.heapOf(u) : undefined;
    if (grove) return !!this.at(grove.p[0], grove.p[1], grove.p[2], out);
    if (u.order === ORDER_AMOVE || u.order === ORDER_GUARD) return !!this.at(u.post[0], u.post[1], u.post[2], out);
    if (u.order === ORDER_BUILD) return this.building(world, u.site, out);
    if (u.order === ORDER_STAY) return this.building(world, u.stay, out);
    if (u.order === ORDER_TRAIN) return this.building(world, u.lodge, out);
    if (u.order === ORDER_ATTACK && u.foeB) return this.building(world, u.foeB, out);
    return false;
  }
}
