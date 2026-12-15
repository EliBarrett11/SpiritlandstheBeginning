import * as THREE from 'three/webgpu';
import type { World } from '../sim';
import { ALIVE, KIN, ORDER_CHOP, ORDER_MOVE, ORDER_TASK, type Unit } from '../sim/units';
import { SPHERE_UNITS } from '../sim/cube';
import type { GameCamera } from '../render/camera';
import type { KinView } from '../render/kin';
import type { OrderMarkers } from '../render/orderMarkers';
import type { TreeView } from '../render/trees';
import { R } from '../render/terrainMath';
import { Hud } from '../ui/hud';
import { CURSOR_BUILD, CURSOR_CHOP, CURSOR_MOVE } from '../ui/icons';

/** The player's village (and tribe). */
export const PLAYER_VILLAGE = 0;

/**
 * Step 9a, commanding Kin: selection (click, box drag, double-click = all your Kin on screen, Ctrl+1-9 groups, 1-9
 * select a group and twice centres on it, `.` the next idle Kin, Esc clears), orders (right-click ground = Move, a tree
 * = Chop, Shift queues; the panel's buttons and M / C / S / H), the cursor, and the interface. Every order goes through
 * world.issue (the command queue with its input delay). In debug mode (` toggles) the old 7b-7e behaviour remains:
 * any unit can be selected, and the debug keys work.
 */
export class OrderInput {
  readonly hud: Hud;
  debug: boolean;
  mode: 'move' | 'chop' | null = null;
  shift = false;
  private readonly groups: number[][] = [];
  private lastGroup = { n: -1, t: 0 };
  /** Step 9b, tools: the last group made (which keys reached the page). */
  groupSet = { n: -1, how: '', t: 0 };
  private lastClick = { t: 0, x: 0, y: 0 };
  private idleNext = 0;
  private frame = 0;
  private hoverTree = -1;
  private cursor = '';
  private readonly treeBase: Float32Array;
  private readonly treeTop: Float32Array;
  private readonly counts = { chopping: 0, carrying: 0, moving: 0, idle: 0, building: 0, total: 0 };
  private readonly selCounts = { chopping: 0, carrying: 0, moving: 0, idle: 0, building: 0, total: 0 };
  private readonly ownSel = new Set<number>();
  private readonly _v = new THREE.Vector3();
  private readonly _w = new THREE.Vector3();
  private readonly _g = new THREE.Vector3();
  private readonly _m = new THREE.Matrix4();
  readonly pointer = { x: -1, y: -1 };
  /** Step 9b: the building input's parts the orders use (set by main once both exist). */
  hooks = {
    hut: (): void => {},
    /** Step 10a: a lodge's button (rules type 4-7). */
    lodge: (_type: number): void => {},
    placeType: (): number => 0,
    settings: (): void => {},
    /** A site under a screen point (right-click = help build), or -1. */
    siteAt: (_x: number, _y: number): number => -1,
    placing: (): boolean => false,
    barOpen: (): boolean => false,
    doing: (_u: Unit): string => '',
  };
  private hoverSite = -1;
  /** Step 9b: the first selected Kin of yours (the portrait shows it), -1 none. */
  firstId = -1;

  constructor(
    private readonly world: World,
    private readonly kin: KinView,
    private readonly cam: GameCamera,
    trees: TreeView,
    private readonly markers: OrderMarkers,
    private readonly canvas: HTMLElement,
    debug: boolean,
    private readonly onDebug: (on: boolean) => void,
  ) {
    this.debug = debug;
    this.hud = new Hud({
      idle: () => this.nextIdle(),
      move: () => this.setMode('move'),
      chop: () => this.setMode('chop'),
      stop: () => this.stop(),
      life: () => this.life(),
      hut: () => this.hooks.hut(),
      lodge: (t) => this.hooks.lodge(t),
      settings: () => this.hooks.settings(),
    });
    // Tree trunks (world): the base and a point 55% up, for picking a tree under the cursor.
    const n = world.trees.count;
    this.treeBase = new Float32Array(n * 3);
    this.treeTop = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) {
      const M = trees.placedMatrix(k, this._m);
      const p = this._v.setFromMatrixPosition(M);
      const info = trees.shapeInfo(k);
      const up = this._w.copy(p).normalize().multiplyScalar(info.top * info.scale * 0.55);
      this.treeBase.set([p.x, p.y, p.z], k * 3);
      this.treeTop.set([p.x + up.x, p.y + up.y, p.z + up.z], k * 3);
    }
    cam.keyTaken = (code) => code === 'KeyS' && !this.debug && this.own().length > 0;
    window.addEventListener('pointermove', (e) => {
      this.pointer.x = e.clientX;
      this.pointer.y = e.clientY;
    });
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('keyup', (e) => {
      if (e.key === 'Shift') this.shift = false;
    });
    window.addEventListener('blur', () => (this.shift = false));
  }

  /** The selected Kin that are yours (the ones orders go to). */
  own(): number[] {
    const out: number[] = [];
    for (const u of this.world.units.list) if (this.kin.selected.has(u.id) && this.isOwn(u)) out.push(u.id);
    return out;
  }

  private isOwn(u: { village: number; type: number; state: number }): boolean {
    return u.village === PLAYER_VILLAGE && u.type === KIN && u.state === ALIVE;
  }

  private ownIds(): Set<number> {
    const s = new Set<number>();
    for (const u of this.world.units.list) if (this.isOwn(u)) s.add(u.id);
    return s;
  }

  setMode(m: 'move' | 'chop' | null): void {
    this.mode = m && this.own().length ? m : null;
  }

  /** A selection from a click or box (screen points of the people). Returns true when a click picked nobody. */
  select(pts: { id: number; x: number; y: number }[], x0: number, y0: number, x1: number, y1: number, add: boolean): void {
    const mine = this.debug ? null : this.ownIds();
    const ok = (id: number) => !mine || mine.has(id);
    if (!add) this.kin.selected.clear();
    const now = performance.now();
    if (x1 - x0 < 6 && y1 - y0 < 6) {
      let best: number | null = null, bd = 40 * 40;
      for (const p of pts) {
        if (!ok(p.id)) continue;
        const d = (p.x - x0) ** 2 + (p.y - y0) ** 2;
        if (d < bd) {
          bd = d;
          best = p.id;
        }
      }
      const dbl = now - this.lastClick.t < 380 && Math.hypot(x0 - this.lastClick.x, y0 - this.lastClick.y) < 12;
      this.lastClick = { t: dbl ? 0 : now, x: x0, y: y0 };
      if (dbl && best !== null) {
        // Double-click: all your Kin on screen.
        for (const p of pts) if (ok(p.id) && p.x >= 0 && p.y >= 0 && p.x <= innerWidth && p.y <= innerHeight) this.kin.selected.add(p.id);
      } else if (best !== null) this.kin.selected.add(best);
    } else for (const p of pts) if (ok(p.id) && p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1) this.kin.selected.add(p.id);
    this.mode = null;
  }

  /** The choppable tree under a screen point (its trunk or lower crown), or -1. */
  treeAt(x: number, y: number): number {
    const g = this.cam.screenToGround(x, y, this._g);
    if (!g) return -1;
    const cam = this.cam.camera;
    const woods = this.world.woods;
    let best = -1, bd = Infinity;
    const b = this.treeBase, t = this.treeTop;
    for (let k = 0, n = this.world.trees.count; k < n; k++) {
      const o = k * 3;
      const dx = b[o] - g.x, dy = b[o + 1] - g.y, dz = b[o + 2] - g.z;
      if (dx * dx + dy * dy + dz * dz > 30 * 30) continue;
      if (!woods.hasWork(k)) continue;
      const p = this._v.set(b[o], b[o + 1], b[o + 2]).project(cam);
      const q = this._w.set(t[o], t[o + 1], t[o + 2]).project(cam);
      if (p.z > 1 || q.z > 1) continue;
      const ax = ((p.x + 1) / 2) * innerWidth, ay = ((1 - p.y) / 2) * innerHeight;
      const bx = ((q.x + 1) / 2) * innerWidth, by = ((1 - q.y) / 2) * innerHeight;
      const ex = bx - ax, ey = by - ay;
      const s = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / Math.max(1e-6, ex * ex + ey * ey)));
      const d = Math.hypot(x - ax - ex * s, y - ay - ey * s);
      // The pick width grows with the tree's size on screen (a crown is wide).
      const lim = Math.max(10, Math.hypot(ex, ey) * 0.3);
      if (d < lim && d < bd) {
        bd = d;
        best = k;
      }
    }
    // A fallen trunk: near where its stump stands.
    if (best < 0) {
      let fd = 6 * 6;
      for (const k of woods.active) {
        if (!woods.hasWork(k)) continue;
        const o = k * 3;
        const d = (b[o] - g.x) ** 2 + (b[o + 1] - g.y) ** 2 + (b[o + 2] - g.z) ** 2;
        if (d < fd) {
          fd = d;
          best = k;
        }
      }
    }
    return best;
  }

  private toSphere(v: THREE.Vector3): [number, number, number] {
    const d = this._w.copy(v).normalize().multiplyScalar(SPHERE_UNITS);
    return [Math.round(d.x), Math.round(d.y), Math.round(d.z)];
  }

  /** Orders the selected (own) Kin at a screen point: a tree = Chop, else Move. `want` limits it to one kind. */
  orderAt(x: number, y: number, queue: boolean, want: 'move' | 'chop' | null = null): boolean {
    const ids = this.own();
    if (!ids.length) return false;
    // Step 9b: a Hut plot or unfinished Hut: help build it.
    const site = want ? -1 : this.hooks.siteAt(x, y);
    if (site >= 0) {
      this.world.issue({ kind: 'build', ids, site });
      return true;
    }
    const tree = want === 'move' ? -1 : this.treeAt(x, y);
    if (tree >= 0) {
      this.world.issue({ kind: 'chop', ids, tree, queue });
      this.markers.markTree(tree);
      return true;
    }
    if (want === 'chop') return false;
    const g = this.cam.screenToGround(x, y, this._g);
    if (!g) return false;
    this.world.issue({ kind: 'moveUnits', ids, target: this.toSphere(g), queue });
    this.kin.markTarget(g);
    return true;
  }

  /** A left click while an order button waits: true when it was used. */
  click(x: number, y: number, shift: boolean): boolean {
    if (!this.mode) return false;
    const done = this.orderAt(x, y, shift, this.mode);
    if (done && !shift) this.mode = null;
    return true;
  }

  stop(): void {
    const ids = this.own();
    if (ids.length) this.world.issue({ kind: 'stop', ids });
    this.mode = null;
  }

  life(): void {
    const ids = this.own();
    if (ids.length) this.world.issue({ kind: 'wander', ids, on: true });
    this.mode = null;
  }

  private centreOn(ids: Iterable<number>): void {
    const c = this._v.set(0, 0, 0);
    let n = 0;
    const set = new Set(ids);
    for (const u of this.world.units.list)
      if (set.has(u.id)) {
        c.add(this._w.set(u.p[0], u.p[1], u.p[2]).normalize());
        n++;
      }
    if (n) this.cam.rig.flyTo(c.normalize());
  }

  /** `.`: selects the next idle Kin of yours and centres on it. */
  nextIdle(): void {
    const idle = this.world.units.list.filter((u) => this.isOwn(u) && !u.log && u.order !== ORDER_CHOP && u.order !== ORDER_MOVE && u.order !== ORDER_TASK);
    if (!idle.length) return;
    const u = idle[this.idleNext++ % idle.length];
    this.kin.selected.clear();
    this.kin.selected.add(u.id);
    this.centreOn([u.id]);
  }

  private onKey(e: KeyboardEvent): void {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    if (e.key === 'Shift') this.shift = true;
    if (e.code === 'Backquote') {
      this.debug = !this.debug;
      this.onDebug(this.debug);
      return;
    }
    if (e.code === 'Escape') {
      if (this.mode) this.mode = null;
      else this.kin.selected.clear();
      return;
    }
    if (e.code === 'Period' && !e.repeat) {
      this.nextIdle();
      return;
    }
    const dm = /^Digit([1-9])$/.exec(e.code);
    if (dm && (e.ctrlKey || e.altKey)) {
      // Ctrl+1-9: this selection becomes group n. In a window Chrome keeps Ctrl+1-9 for its tabs (only full screen,
      // with the keyboard locked, hands them to the page), so Alt+1-9 does the same (step 9b).
      e.preventDefault();
      this.groups[Number(dm[1])] = this.own();
      this.groupSet = { n: Number(dm[1]), how: e.ctrlKey ? 'ctrl' : 'alt', t: performance.now() };
      return;
    }
    if (this.debug) return; // the old debug keys (in main) use the digits, C, H, S...
    if (dm && !e.shiftKey && !e.altKey && !e.repeat) {
      const n = Number(dm[1]);
      const g = (this.groups[n] ?? []).filter((id) => this.world.units.list.some((u) => u.id === id && u.state === ALIVE));
      if (!g.length) return;
      this.kin.selected.clear();
      for (const id of g) this.kin.selected.add(id);
      const now = performance.now();
      if (this.lastGroup.n === n && now - this.lastGroup.t < 450) this.centreOn(g);
      this.lastGroup = { n, t: now };
      this.mode = null;
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || !this.own().length) return;
    if (e.code === 'KeyS') this.stop();
    else if (e.code === 'KeyH') this.life();
    else if (e.code === 'KeyM') this.setMode('move');
    else if (e.code === 'KeyC') this.setMode('chop');
  }

  /** Per frame: markers, the cursor, and (a few times a second) the interface numbers. */
  update(dt: number): void {
    this.markers.update(this.world, this.kin.selected, this.shift, dt);
    if (this.frame++ % 6) return;
    // The cursor: an axe over a tree, a ring over the ground, while your Kin are selected.
    this.ownSel.clear();
    for (const u of this.world.units.list) if (this.kin.selected.has(u.id) && this.isOwn(u)) this.ownSel.add(u.id);
    let want = '';
    if (this.ownSel.size && this.pointer.x >= 0 && !this.hooks.placing()) {
      this.hoverSite = this.mode ? -1 : this.hooks.siteAt(this.pointer.x, this.pointer.y);
      this.hoverTree = this.mode === 'move' || this.hoverSite >= 0 ? -1 : this.treeAt(this.pointer.x, this.pointer.y);
      if (this.hoverSite >= 0) want = CURSOR_BUILD;
      else if (this.hoverTree >= 0) want = CURSOR_CHOP;
      else if (this.mode !== 'chop' && this.cam.screenToGround(this.pointer.x, this.pointer.y, this._g)) want = CURSOR_MOVE;
    }
    if (want !== this.cursor) {
      this.cursor = want;
      this.canvas.style.cursor = want;
    }
    const units = this.world.units;
    units.workCounts(PLAYER_VILLAGE, undefined, this.counts);
    const sel = this.ownSel.size ? units.workCounts(PLAYER_VILLAGE, this.ownSel, this.selCounts) : null;
    let first: Unit | null = null;
    // The first selected (in the order they were picked).
    for (const id of this.kin.selected)
      if (this.ownSel.has(id)) {
        first = units.list.find((u) => u.id === id) ?? null;
        break;
      }
    this.firstId = first ? first.id : -1;
    this.hud.update({
      wood: this.world.woods.wood[PLAYER_VILLAGE], kin: this.counts.total, housing: units.housing[PLAYER_VILLAGE] ?? 0, idle: this.counts.idle, sel,
      doing: first ? this.hooks.doing(first) : '', mode: this.mode, build: this.hooks.barOpen() || this.hooks.placing(), placing: this.hooks.placing(), placeType: this.hooks.placeType(),
    });
  }

  /** The ground point (world) under the cursor, for tools. */
  groundAt(x: number, y: number): THREE.Vector3 | null {
    const g = this.cam.screenToGround(x, y);
    return g ? g.normalize().multiplyScalar(R) : null;
  }
}
