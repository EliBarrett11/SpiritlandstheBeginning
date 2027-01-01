import { named } from '../ui/names';
import * as THREE from 'three/webgpu';
import { boarding } from './vesselPick';
import { BUILD } from '../sim/economy';
import { BOAT, VESSEL_NAMES, type Vessel } from '../sim/vessels';
import type { World } from '../sim';
import { HEAP_ID, type Grove, type Heap } from '../sim/food';
import { isGreat, SPELLS } from '../sim/spells';
import { HEAD_RULES } from '../sim/heads';
import { SPRING_ID, type Spring } from '../sim/springs';
import { atSite, walkTo } from '../ui/markInfo';
import { ALIVE, CALLER, DEAD, DOWN, DROWNED, inFight, isWarrior, KIN, ORDER_CAST, ORDER_NONE, ORDER_WANDER, ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER, unitsFromCm, type Unit } from '../sim/units';
import { livingCaller } from '../ui/ownCaller';
import { crackingText } from '../ui/skyText';
import { queueMaxOf } from '../sim/lodgeLine';
import { DESTROYED, DOCK, LODGE_SHIELD, isKinBuilt, type Building } from '../sim/buildings';
import { SPHERE_UNITS } from '../sim/cube';
import type { GameCamera } from '../render/camera';
import type { KinView } from '../render/kin';
import type { OrderMarkers } from '../render/orderMarkers';
import type { TreeView } from '../render/trees';
import { R } from '../render/terrainMath';
import { UnitBanners, type BannerRow } from '../ui/banners';
import { bannerAdds, bannerPick } from './bannerPick';
import { Hud } from '../ui/hud';
import { CURSOR_ATTACK, CURSOR_BOARD, CURSOR_BUILD, CURSOR_CHOP, CURSOR_MOVE, CURSOR_TRAIN } from '../ui/icons';

const NOBODY: ReadonlySet<number> = new Set();
/** Step 144: hover orders that show the plain pointer. */
const GOODS_ORDERS: ReadonlySet<string> = new Set(['Fetch', 'Pray', 'Be blessed', 'Rest here', 'Keep watch']);

/** Step 10b: an order button waiting for a click (Move, Chop; the warriors' Attack, Attack-move, Guard). */
export type OrderMode = 'move' | 'chop' | 'attack' | 'amove' | 'guard' | 'patrol' | 'repair' | 'fire' | 'mark';

/** The player's village (and tribe). Step 11a: the debug "control the rival" switch changes it (a live binding). */
export let PLAYER_VILLAGE = 0;
export function setPlayerVillage(v: number): void {
  PLAYER_VILLAGE = v;
}

/**
 * Step 9a, commanding Kin: selection (click, box drag, double-click = all your Kin on screen, Ctrl+1-9 groups, 1-9
 * select a group and twice centres on it, `.` the next idle Kin, Esc clears), orders (right-click ground = Move, a tree
 * = Chop, Shift queues; the panel's buttons and M / C / S / H), the cursor, and the interface. Every order goes through
 * world.issue (the command queue with its input delay). In debug mode (` toggles) the old 7b-7e behaviour remains:
 * any unit can be selected, and the debug keys work.
 */
/** 13a-fix: whether a screen point is on a unit's body (p at its middle, ph its height in px; a few px of slack). */
export function onBody(p: { x: number; y: number; ph?: number }, x: number, y: number): boolean {
  // (Step 212: someone just beside the camera, off the screen, comes out millions of pixels tall: every click was on them.)
  const h = Math.min(p.ph ?? 40, 2000);
  return Math.abs(x - p.x) <= Math.max(7, h * 0.28) && Math.abs(y - p.y) <= h * 0.55 + 4;
}

/** Step 194: what your Spiritcaller does, in a word or two (her banner). */
const callerDoing = (u: Unit): string => (u.state !== ALIVE ? 'knocked down' : u.order === ORDER_CAST ? 'casting' : u.vessel ? 'aboard' : u.foeU || u.foeB ? 'fighting' : u.walking ? 'on the move' : 'ready');

export class OrderInput {
  readonly hud: Hud;
  /** Step 194: the unit banners at the bottom right. */
  readonly banners: UnitBanners;
  private bannerFrame = 0;
  /** Whether the tribe has had a Spiritcaller in this match (her banner stands from then on). */
  private hadHer = false;
  private readonly inView = new Set<number>();
  debug: boolean;
  mode: OrderMode | null = null;
  shift = false;
  readonly groups: number[][] = [];
  private lastGroup = { n: -1, t: 0 };
  /** Step 9b, tools: the last group made (which keys reached the page). */
  groupSet = { n: -1, how: '', t: 0 };
  private lastClick = { t: 0, x: 0, y: 0 };
  private frame = 0;
  private hoverTree = -1;
  private cursor = '';
  private readonly treeBase: Float32Array;
  private readonly treeTop: Float32Array;
  private readonly ownSel = new Set<number>();
  private readonly _v = new THREE.Vector3();
  private readonly _w = new THREE.Vector3();
  private readonly _g = new THREE.Vector3();
  private readonly _m = new THREE.Matrix4();
  readonly pointer = { x: -1, y: -1 };
  /** Step 212: the canoe or balloon that is chosen itself (id, 0 none): an empty one, or another tribe's. */
  vessel = 0;
  /** Step 9b: the building input's parts the orders use (set by main once both exist). */
  hooks = {
    hut: (): void => {},
    /** Step 10a: a lodge's button (rules type 4-7). */
    lodge: (_type: number): void => {},
    placeType: (): number => 0,
    /** Step 254: the building the player should place next (its rules type; -1 none). */
    hint: (): number => -1,
    /** Step 296: what the hint for new players makes shine. */
    lead: (): { build?: number; spell?: number } => ({}),
    settings: (): void => {},
    /** A site under a screen point (right-click = help build), or -1. */
    siteAt: (_x: number, _y: number): number => -1,
    placing: (): boolean => false,
    barOpen: (): boolean => false,
    doing: (_u: Unit): string => '',
    /** Step 10b: the player's finished lodge under a screen point (Kin right-click it to train), or null. */
    lodgeAt: (_x: number, _y: number): { id: number; type: number } | null => null,
    /** Step 14d: the player's finished Watch Tower under a screen point (warriors right-click it to man it), or null. */
    towerAt: (_x: number, _y: number): { id: number } | null => null,
    /** Step 130: your finished Hut under a screen point (people go inside), with how many beds it has, or null. */
    homeAt: (_x: number, _y: number): { id: number; beds: number } | null => null,
    /** Step 10b: a lodge's name in a sentence. */
    lodgeName: (_type: number): string => 'the lodge',
    /** 13a-fix: the building picker: your Spirit Circle under a screen point (null: no building there at all). */
    circleAt: (_x: number, _y: number): boolean | null => null,
    /** Step 208: your finished Campfire under a screen point (its id), or 0 (Kin pray there). */
    fireAt: (_x: number, _y: number): number => 0,
    /** 13a-fix: the right-click order over the building under the cursor ('' none), and whether it is one of yours. */
    hoverOrder: (): string => '',
    /** Step 144: whether the player has ever seen this ground (a grid point). */
    explored: (_point: number): boolean => true,
    /** Step 146: the player sees this point now. */
    seen: (_point: number): boolean => true,
    /** Step 148: the player's Storehouse that is selected (building id, 0 none). */
    store: (): number => 0,
    hoverOwn: (): boolean => false,
    /** Step 11a: any building under a screen point; every unit's screen point (Kin, warriors, Spiritcallers);
     *  the rival control switch changed (the renderer's viewer side). */
    anyBuildingAt: (_x: number, _y: number): Building | null => null,
    /** Step 219: whether the player has found a tree. */
    treeKnown: (_tree: number): boolean => true,
    points: (): { id: number; x: number; y: number; ph?: number }[] => [],
    /** Step 16a: the vessel under a screen point (id, -1 none); your finished Dock or Balloon Hut under it (Kin make vessels there). */
    vesselAt: (_x: number, _y: number): number => 0,
    yardAt: (_x: number, _y: number): { id: number; type: number } | null => null,
    /** Step 62: the Watcher Head under a screen point (its id), or -1 (step 217: anyone right-clicks it to pray there). */
    headAt: (_x: number, _y: number): number => -1,
    /** Step 64: whether a screen point is on the Hall of the First Ones (your Spiritcaller right-clicks it to pray there). */
    hallAt: (_x: number, _y: number): boolean => false,
    /** Step 65: whether a screen point is on the Sky Stone (Kin right-click it to hammer at it). */
    skyAt: (_x: number, _y: number): boolean => false,
  };
  /** Step 10b: a short message over the panel (a full training line...). */
  private readonly sayEl = document.createElement('div');
  private sayT = 0;
  /** Step 10b: the selection by kind (index role 0 Kin .. 4 Shade), and the tribe's warriors by kind. */
  private readonly selKinds = [0, 0, 0, 0, 0];
  private hoverSite = -1;
  /** Step 219: the world as the player last saw it (set by main): the trees the mouse finds. */
  shown: World;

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
    this.shown = world;
    this.debug = debug;
    this.hud = new Hud({ hut: () => this.hooks.hut(), lodge: (t) => this.hooks.lodge(t) });
    this.banners = new UnitBanners((role, all, anyone) => this.bannerTap(role, all, anyone), () => this.countBanners());
    this.sayEl.className = 'hud-say';
    this.sayEl.style.opacity = '0';
    document.body.appendChild(this.sayEl);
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
    // S (Stop) with your units selected; step 10b: A (Attack-move) and D (Stand ground) with warriors selected.
    // Step 50 (Elliott): WASD (and the arrows) always move the camera, Q/E always turn it; no order takes them.
    cam.keyTaken = () => false;
    window.addEventListener('pointermove', (e) => {
      // (Step 194: over a panel nothing on the ground behind it is pointed at.)
      this.pointer.x = e.target instanceof HTMLCanvasElement ? e.clientX : -1;
      this.pointer.y = e.clientY;
    });
    window.addEventListener('keydown', (e) => this.onKey(e));
    // Step 16a: L with people in a vessel selected: Land / get out (before the debug keys, which also use L).
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'KeyL' || e.repeat || e.ctrlKey || e.altKey || e.metaKey || this.debug || !this.aboard().length) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.land();
    }, { capture: true });
    window.addEventListener('keyup', (e) => {
      if (e.key === 'Shift') this.shift = false;
    });
    window.addEventListener('blur', () => (this.shift = false));
  }

  /** Step 241: those of yours up on a Watch Tower at the last look. */
  private readonly perched = new Set<number>();

  /**
   * Step 241 (Elliott): someone up on a Watch Tower is chosen only from the tower itself, so that it is not left by
   * accident: whoever goes up drops out of the selection (your Spiritcaller stays when she alone is chosen: her spells).
   */
  private leaveWatch(): void {
    const sel = this.kin.selected;
    for (const u of this.world.units.list) {
      // Step 257: the dead are let go at once: no ring stays round a body.
      if (!this.debug && !inFight(u)) sel.delete(u.id);
      if (!u.onTower || u.village !== PLAYER_VILLAGE) {
        this.perched.delete(u.id);
        continue;
      }
      if (this.perched.has(u.id)) continue;
      this.perched.add(u.id);
      if (!this.debug && !(u.type === CALLER && sel.size === 1)) sel.delete(u.id);
    }
  }

  /** Step 241: of these people, those a selection may take: not the ones up on a Watch Tower. */
  pickable(ids: readonly number[]): number[] {
    return ids.filter((id) => !this.world.units.byId(id)?.onTower);
  }

  /** The selected Kin that are yours (the ones orders go to). */
  own(): number[] {
    const out: number[] = [];
    for (const u of this.world.units.list) if (this.kin.selected.has(u.id) && this.isOwn(u)) out.push(u.id);
    return out;
  }

  /** Step 133: everyone an order moves: your selected Kin and warriors, and your Spiritcaller when she is among them. */
  movers(): number[] {
    return [...this.own(), ...this.herSelected()];
  }

  /** Step 133: your Spiritcaller's id in a list if she is selected (alive), else an empty one. */
  private herSelected(): number[] {
    const her = this.world.units.list.find((u) => u.type === CALLER && u.village === PLAYER_VILLAGE && u.state === ALIVE && !u.phantomT && this.kin.selected.has(u.id));
    return her ? [her.id] : [];
  }

  private isOwn(u: { village: number; type: number; state: number; inside?: boolean; storm?: number }): boolean {
    // Step 10b: one training inside a lodge can't be picked. (Step 205: one storming an enemy home still takes orders.)
    return u.village === PLAYER_VILLAGE && u.type === KIN && u.state === ALIVE && (!u.inside || !!u.storm);
  }

  /** Step 10b: the selected warriors of yours (ids). */
  warriors(): number[] {
    const out: number[] = [];
    for (const u of this.world.units.list) if (this.kin.selected.has(u.id) && this.isOwn(u) && isWarrior(u)) out.push(u.id);
    return out;
  }

  /** Step 215: told when an order can't be done (its sound). */
  refused: (() => void) | null = null;
  private no(text: string): void {
    this.say(text);
    this.refused?.();
  }

  /** Step 10b: a short message over the panel for a few seconds. */
  say(text: string): void {
    this.sayEl.textContent = named(text);
    this.sayEl.style.opacity = '1';
    this.sayT = 2.6;
  }

  /** Step 10b: Stand ground (D): on for all the selected warriors, or off if they all stand already. */
  hold(): void {
    const ids = this.warriors();
    if (!ids.length) return;
    const all = ids.every((id) => this.world.units.byId(id)?.hold);
    this.world.issue({ kind: 'holdGround', ids, on: !all });
    this.mode = null;
  }

  /**
   * Step 10b: Disguise (V): the selected Shades put on another tribe's look, the next rival tribe with each press (then
   * their own again); Shift+V takes it off. Step 234: the faces over them (disguise.ts) do the same with a click.
   */
  disguise(off: boolean): void {
    const us = this.ofRole(ROLE_SHADE).map((id) => this.world.units.byId(id)!), looks = [...this.rivalTribes(), -1];
    if (!us.length) return;
    // (All of them the same: the look after the first one's.)
    this.wear(us, off ? -1 : looks[(looks.indexOf(us[0].disguisedAs) + 1) % looks.length]);
  }

  /** Step 234: the rival tribes there are to look like (set by main). */
  rivalTribes: () => readonly number[] = () => [0, 1, 2, 3].filter((t) => t !== PLAYER_VILLAGE % 4);

  /** Step 234: these Shades take on the look of a tribe's Kin (-1: their own look again). */
  wear(us: readonly Unit[], tribe: number): void {
    const able = tribe < 0 ? us : us.filter((u) => this.world.units.mayDisguise(u));
    if (!able.length) return this.no('Just unmasked: it must get away first');
    for (const u of able) this.world.issue({ kind: 'disguise', id: u.id, tribe });
  }

  /** Step 10b: Sneak (N): the selected Shades sneak (slow, bent low), or stop sneaking if they all are. */
  sneak(): void {
    const ids = this.warriors().filter((id) => this.world.units.byId(id)?.role === ROLE_SHADE);
    if (!ids.length) return;
    this.world.issue({ kind: 'sneak', ids, on: !ids.every((id) => this.world.units.byId(id)?.sneak) });
  }

  /** Step 154: Lookout (U): the selected Shades hide where they stand and see far, or stop if they all do (Shift: after their orders). */
  lookout(queue = false): void {
    const ids = this.ofRole(ROLE_SHADE);
    if (!ids.length) return;
    this.world.issue({ kind: 'lookout', ids, on: queue || !ids.every((id) => this.world.units.byId(id)?.lookout), queue });
    this.mode = null;
  }

  /** Step 246: Auto-Scout (O, or the eye over them): these Shades explore by themselves, or stop if they all do. */
  autoScout(us: readonly Unit[] = this.ofRole(ROLE_SHADE).map((id) => this.world.units.byId(id)!), on = !us.every((u) => u.scout)): void {
    if (!us.length) return;
    this.world.issue({ kind: 'autoScout', ids: us.map((u) => u.id), on });
    this.mode = null;
  }

  /** Step 10b: a kind's icon in the selection panel: keep only that kind selected (role 0 = the Kin). */
  narrow(role: number): void {
    for (const u of this.world.units.list) if (this.kin.selected.has(u.id) && (!this.isOwn(u) || u.role !== role)) this.kin.selected.delete(u.id);
    this.mode = null;
  }

  /** Step 10b: the practice dummy under a screen point (its body), or -1. */
  dummyAt(x: number, y: number): number {
    let best = -1, bd = 34 * 34;
    for (const [id, at] of this.kin.dummyAt) {
      const p = this._v.copy(at).project(this.cam.camera);
      if (p.z > 1) continue;
      const sx = ((p.x + 1) / 2) * innerWidth, sy = ((1 - p.y) / 2) * innerHeight;
      const d = (sx - x) ** 2 + (sy - y) ** 2;
      if (d < bd) {
        bd = d;
        best = id;
      }
    }
    return best;
  }

  private ownIds(): Set<number> {
    const s = new Set<number>();
    for (const u of this.world.units.list) if (this.isOwn(u) && !u.onTower) s.add(u.id);
    return s;
  }

  setMode(m: OrderMode | null): void {
    const war = m === 'amove' || m === 'guard' || m === 'patrol';
    const need = war ? this.warriors() : m === 'fire' || m === 'mark' ? this.ofRole(ROLE_SHADE) : m === 'repair' ? this.ofRole(ROLE_KIN) : m === 'move' ? this.movers() : this.own();
    this.mode = m && need.length ? m : null;
  }

  /** Step 11a: the selected units of yours of one role (ROLE_KIN: Kin, not the Spiritcaller). */
  ofRole(role: number): number[] {
    return this.own().filter((id) => this.world.units.byId(id)?.role === role);
  }

  /** Step 11a: the selected Truthsingers chant where they stand (until moved). */
  chant(): void {
    const ids = this.ofRole(ROLE_SINGER);
    if (ids.length) this.world.issue({ kind: 'chant', ids });
  }

  /** Step 11a: all selected units are Shades (B is Set fire, not the build bar). */
  shadeOnly(): boolean {
    const ids = this.own();
    return ids.length > 0 && ids.every((id) => this.world.units.byId(id)?.role === ROLE_SHADE);
  }

  /** Whether a unit is an enemy as the player sees it (a Shade disguised as one of yours looks like your Kin). */
  private enemy(u: Unit): boolean {
    const mine = PLAYER_VILLAGE % 4;
    return u.village !== PLAYER_VILLAGE && u.tribe !== mine && (u.state === ALIVE || u.state === DOWN) && !u.inside && u.role !== 5 && !(u.role === ROLE_SHADE && u.disguisedAs === mine);
  }

  /** Step 11a: the enemy unit under a screen point (within 26 px of its middle), or null. */
  enemyAt(x: number, y: number): Unit | null {
    let best: Unit | null = null, bd = 26 * 26;
    for (const p of this.hooks.points()) {
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d >= bd) continue;
      const u = this.world.units.byId(p.id);
      if (!u || !this.enemy(u)) continue;
      bd = d;
      best = u;
    }
    // Step 212: an enemy canoe or balloon with people in it is as good as those people, for Emberthrowers.
    if (!best && this.ofRole(ROLE_EMBER).length) {
      const v = this.world.units.vessels.byId(this.hooks.vesselAt(x, y));
      if (v && v.village !== PLAYER_VILLAGE)
        for (const id of v.seats) {
          const u = id ? this.world.units.byId(id) : undefined;
          if (u && this.enemy(u)) return u;
        }
    }
    return best;
  }

  /** A selection from a click or box (screen points of the people). Returns true when a click picked nobody. */
  /**
   * 13a-fix: tight: a click over a building picks a unit only when it is on the unit itself (its body on screen, from
   * its height ph in px), not merely near it.
   */
  select(pts: { id: number; x: number; y: number; ph?: number }[], x0: number, y0: number, x1: number, y1: number, add: boolean, tight = false, same = false): void {
    // Step 11a: an enemy's disguised Shade caught by a click or box is revealed at once (a rules command, so it works
    // the same online). A click on no unit of yours may pick an enemy (shown, read only).
    this.vessel = 0;
    const units = this.world.units;
    const myTribe = PLAYER_VILLAGE % 4;
    const isClick = x1 - x0 < 6 && y1 - y0 < 6;
    let near: { id: number; d: number; x: number; y: number; ph?: number } | null = null;
    for (const p of pts) {
      const u = units.byId(p.id);
      if (!u || u.village === PLAYER_VILLAGE || (!this.debug && !inFight(u))) continue;
      if (isClick) {
        const d = (p.x - x0) ** 2 + (p.y - y0) ** 2;
        if (d < 30 * 30 && (!near || d < near.d)) near = { id: p.id, d, x: p.x, y: p.y, ph: p.ph };
      } else if (u.role === ROLE_SHADE && u.disguisedAs >= 0 && u.tribe !== myTribe && p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1)
        this.world.issue({ kind: 'reveal', id: u.id });
    }
    if (near && !this.debug) {
      const u = units.byId(near.id)!;
      if (u.role === ROLE_SHADE && u.disguisedAs >= 0 && u.tribe !== myTribe) this.world.issue({ kind: 'reveal', id: u.id });
    }
    const mine = this.debug ? null : this.ownIds();
    // Step 12a: your Spiritcaller too (the spell bar shows while she is selected).
    if (mine) for (const u of this.world.units.list) if (u.type === CALLER && u.village === PLAYER_VILLAGE && u.state === ALIVE && !u.onTower) mine.add(u.id);
    const ok = (id: number) => !mine || mine.has(id);
    if (!add) this.kin.selected.clear();
    const now = performance.now();
    if (x1 - x0 < 6 && y1 - y0 < 6) {
      let best: number | null = null, bd = 40 * 40;
      for (const p of pts) {
        if (!ok(p.id)) continue;
        if (tight && !onBody(p, x0, y0)) continue;
        const d = (p.x - x0) ** 2 + (p.y - y0) ** 2;
        if (d < bd) {
          bd = d;
          best = p.id;
        }
      }
      // Step 133: an enemy clicked right on (nearer the cursor than anyone of yours) is picked, to see what it is.
      const other = near && !add && (!tight || onBody(near, x0, y0)) ? near : null;
      if (other && !mine?.has(other.id) && other.d < bd) best = null;
      const dbl = now - this.lastClick.t < 380 && Math.hypot(x0 - this.lastClick.x, y0 - this.lastClick.y) < 12;
      this.lastClick = { t: dbl ? 0 : now, x: x0, y: y0 };
      if ((dbl || same) && best !== null) {
        // Double-click or Ctrl+click (step 17d: of the same kind): all your people of that kind on screen.
        const kindOf = (id: number): number => {
          const u = units.byId(id);
          return !u ? -1 : u.type === CALLER ? 99 : u.role;
        };
        const want = kindOf(best);
        for (const p of pts) if (ok(p.id) && kindOf(p.id) === want && p.x >= 0 && p.y >= 0 && p.x <= innerWidth && p.y <= innerHeight) this.kin.selected.add(p.id);
      } else if (best !== null) {
        // Step 17d: Shift+click on one already selected drops it.
        if (add && this.kin.selected.has(best)) this.kin.selected.delete(best);
        else this.kin.selected.add(best);
      } else if (other) this.kin.selected.add(other.id);
    } else {
      const inBox = pts.filter((p) => ok(p.id) && p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1).map((p) => p.id);
      // Step 102: warriors in the box: the Kin among them stay at their work (Ctrl held: everyone).
      const war = !same && !this.debug && inBox.some((id) => isWarrior(units.byId(id) as Unit));
      for (const id of inBox) {
        const u = units.byId(id);
        if (!war || !u || u.type === CALLER || isWarrior(u)) this.kin.selected.add(id);
      }
    }
    this.mode = null;
  }

  /** The Food Source under a screen point (its middle, one of its plants, or an animal of its herd in sight), once its ground has been seen. */
  groveAt(x: number, y: number): Grove | null {
    const F = this.world.units.food;
    if (!F.on) return null;
    const g = this.cam.screenToGround(x, y, this._g);
    if (!g) return null;
    const p = this.toSphere(g);
    const near = (q: readonly number[], cm: number): boolean => (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2 < unitsFromCm(cm) ** 2;
    for (const o of F.groves) if (this.hooks.explored(o.point) && (near(o.p, 600) || F.herds.herd(o.id)?.beasts.some((b) => near(b.p, 230) && this.hooks.seen(b.point)))) return o;
    return null;
  }

  /** Step 148: the goods lying on the ground under a screen point, where the player sees them now. */
  heapAt(x: number, y: number): Heap | null {
    const F = this.world.units.food;
    if (!F.heaps.length) return null;
    const g = this.cam.screenToGround(x, y, this._g);
    if (!g) return null;
    const p = this.toSphere(g), r = unitsFromCm(260) ** 2;
    for (const h of F.heaps) if ((h.p[0] - p[0]) ** 2 + (h.p[1] - p[1]) ** 2 + (h.p[2] - p[2]) ** 2 < r && this.hooks.seen(h.point)) return h;
    return null;
  }

  /** The choppable tree under a screen point (its trunk or lower crown), or -1. */
  treeAt(x: number, y: number): number {
    const g = this.cam.screenToGround(x, y, this._g);
    if (!g) return -1;
    const cam = this.cam.camera;
    const woods = this.shown.woods;
    let best = -1, bd = Infinity;
    const b = this.treeBase, t = this.treeTop;
    for (let k = 0, n = this.world.trees.count; k < n; k++) {
      const o = k * 3;
      const dx = b[o] - g.x, dy = b[o + 1] - g.y, dz = b[o + 2] - g.z;
      if (dx * dx + dy * dy + dz * dz > 30 * 30 || !this.hooks.treeKnown(k)) continue;
      if (!woods.hasWork(k) && k !== this.world.trees.old) continue; // step 64h: the Old Giant gathers its logs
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
        if (!woods.hasWork(k) || !this.hooks.treeKnown(k)) continue;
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

  /** Step 16a: the selected people of yours sitting in a vessel. */
  aboard(): number[] {
    const out: number[] = [];
    // Your Spiritcaller counts too (she lands a balloon she rides in like anyone).
    for (const u of this.world.units.list) if (this.kin.selected.has(u.id) && u.vessel && u.village === PLAYER_VILLAGE && u.state === ALIVE) out.push(u.id);
    return out;
  }

  /**
   * Step 212 (Elliott): a click on a canoe or balloon: with your people in it, everyone aboard is chosen (Shift adds them,
   * or drops them if they all were); an empty one, or another tribe's, is chosen itself. False: someone who is not
   * aboard stands right under the mouse, and is meant.
   */
  selectVessel(id: number, x: number, y: number, add: boolean): boolean {
    const U = this.world.units, v = U.vessels.byId(id), sel = this.kin.selected;
    if (!v || v.gone >= 0) return false;
    for (const p of this.hooks.points()) if (onBody(p, x, y) && U.byId(p.id)?.vessel !== id) return false;
    const crew = v.village === PLAYER_VILLAGE ? v.seats.filter((s) => s) : [];
    this.mode = null;
    if (crew.length) {
      const all = add && crew.every((s) => sel.has(s));
      if (!add) sel.clear();
      for (const s of crew) if (all) sel.delete(s);
      else sel.add(s);
      this.vessel = 0;
    } else {
      if (add) return true;
      sel.clear();
      this.vessel = id;
    }
    return true;
  }

  /** Step 212: the vehicles that are chosen: those with someone of yours aboard who is selected, and the one picked itself. */
  chosenVessels(): Set<number> {
    const s = new Set<number>(this.vessel ? [this.vessel] : []);
    for (const id of this.kin.selected) {
      const u = this.world.units.byId(id);
      if (u?.vessel && u.village === PLAYER_VILLAGE) s.add(u.vessel);
    }
    return s;
  }

  /** Step 212: people told to climb into a vehicle: says how many go, or why none can. False: it is out of reach (the order is for the ground there). */
  private climbIn(id: number, ids: readonly number[], queue: boolean): boolean {
    const U = this.world.units, v = U.vessels.byId(id);
    if (!v || v.gone >= 0) return false;
    const can = boarding(U.vessels, v, PLAYER_VILLAGE), what = VESSEL_NAMES[v.kind].toLowerCase();
    if (can === 'away') return false;
    if (can === 'full') this.no(`That ${what} is full`);
    else if (can === 'held') {
      if (this.ofRole(ROLE_EMBER).length) return false; // (They throw at it.)
      this.no(`Enemies are aboard that ${what}: it can be taken only when it is empty`);
    } else {
      const free = v.seats.filter((s) => !s).length, n = Math.min(free, ids.length), who = n === 1 ? 'One goes' : `${n} go`;
      this.world.issue({ kind: 'board', ids, vessel: id, queue });
      this.say(`${who} to ${can === 'take' ? 'take' : 'climb into'} the ${what}${ids.length > free ? ` (it has ${free === 1 ? 'one free seat' : `${free} free seats`})` : ''}`);
    }
    return true;
  }

  /** Step 16a: Land / get out (L): each selected balloon comes down and lets its people out; a canoe at the shore lets them out. */
  land(): void {
    const vs = new Set(this.aboard().map((id) => this.world.units.byId(id)!.vessel));
    const VS = this.world.units.vessels;
    if (vs.size && [...vs].every((id) => { const v = VS.byId(id); return !!v && v.kind === BOAT && VS.shorePoint(v) < 0; })) this.no('No shore here to climb out on. Right-click a beach or a low bank.');
    for (const v of vs) this.world.issue({ kind: 'land', village: PLAYER_VILLAGE, vessel: v });
    this.mode = null;
  }

  /** Step 238: a canoe sent to a cliff goes to the nearest shore people can climb: says so, or that there is none. */
  private sayLanding(vs: ReadonlySet<number>, t: readonly [number, number, number]): void {
    const VS = this.world.units.vessels, pt = this.world.units.graph.locate(t);
    const v = [...vs].map((id) => VS.byId(id)).find((x): x is Vessel => x?.kind === BOAT);
    if (!v || VS.floats(pt)) return;
    const l = VS.landfall(v, t);
    if (!l) this.no('No shore there that anyone could climb. They stay aboard.');
    else if (VS.cliffAt(pt)) this.say('Too steep to land there. They go ashore at the nearest low bank.');
  }

  /** Orders the selected (own) Kin at a screen point: a tree = Chop, else Move. `want` limits it to one kind. */
  orderAt(x: number, y: number, queue: boolean, want: OrderMode | null = null): boolean {
    // Step 133 (Elliott's brother): your Spiritcaller goes with whoever is selected with her.
    const ids = this.movers();
    if (!ids.length) return false;
    // Step 16a: people in a vessel steer it (its Emberthrowers still attack an enemy clicked); a vessel clicked with
    // people selected: they climb in (an empty one of another tribe becomes yours).
    const aboard = this.aboard();
    if (aboard.length && (want === null || want === 'move')) {
      const foe = want === null ? this.enemyAt(x, y) : null;
      if (foe) {
        const embers = aboard.filter((id) => this.world.units.byId(id)?.role === ROLE_EMBER);
        if (embers.length) this.world.issue({ kind: 'attack', ids: embers, unit: foe.id });
      } else {
        const g = this.cam.screenToGround(x, y, this._g);
        // Step 152: an enemy building: a vessel with Emberthrowers comes within range and they throw at it.
        const at = want === null ? this.hooks.anyBuildingAt(x, y) : null;
        const siege = at && at.state !== DESTROYED && this.world.units.villageOfSite(at) !== PLAYER_VILLAGE ? at.id : 0;
        if (g) {
          const vs = new Set(aboard.map((id) => this.world.units.byId(id)!.vessel));
          if (!siege) this.sayLanding(vs, this.toSphere(g));
          for (const v of vs) this.world.issue({ kind: 'sail', village: PLAYER_VILLAGE, vessel: v, target: this.toSphere(g), building: siege });
          this.kin.markTarget(g);
        }
      }
      if (aboard.length === ids.length) return true;
    }
    if (want === null) {
      const vAt = this.hooks.vesselAt(x, y);
      const out = ids.filter((id) => !aboard.includes(id));
      if (vAt > 0 && out.length && this.climbIn(vAt, out, queue)) return true;
      // Step 16a: your finished Dock or Balloon Hut: each Kin makes a vessel there.
      const kinOnly = out.filter((id) => { const u = this.world.units.byId(id); return !!u && u.type === KIN && !isWarrior(u); });
      const yard = kinOnly.length ? this.hooks.yardAt(x, y) : null;
      if (yard) {
        // Step 189: say what happens: how many go, or why none.
        const b = this.world.buildings.byId(yard.id), what = yard.type === DOCK ? 'canoe' : 'balloon';
        const fresh = kinOnly.filter((id) => this.world.units.byId(id)?.craft !== yard.id);
        const go = b ? Math.min(fresh.length, this.world.units.yardRoom(b)) : 0;
        if (go) this.say(go === 1 ? `One Kin goes to make a ${what}` : `${go} Kin go to make a ${what} each${go < fresh.length ? ' (no room for more)' : ''}`);
        else if (fresh.length) this.no(`No more ${what}s can be begun now`);
        this.world.issue({ kind: 'craft', ids: kinOnly, building: yard.id, queue });
        return true;
      }
    }
    // Step 10b: warriors take the war orders; Kin the work (a mixed selection splits).
    const war = this.warriors();
    const her = this.herSelected().filter((id) => !aboard.includes(id));
    const kinIds = ids.filter((id) => !war.includes(id) && this.world.units.byId(id)?.type === KIN);
    // Step 133: those with no order from this click yet: each kind of work takes its people out, and the rest walk there.
    let rest = ids;
    const given = (done: readonly number[]): boolean => {
      rest = rest.filter((id) => !done.includes(id));
      return rest.length === 0;
    };
    // Step 154: Mark, then a click on an enemy: the nearest Shade marks it and those round it.
    if (want === 'mark') {
      const foe = this.enemyAt(x, y);
      if (foe) this.world.issue({ kind: 'mark', ids: this.ofRole(ROLE_SHADE), unit: foe.id });
      return !!foe;
    }
    // Step 11a: an enemy (right-click or Attack): everyone selected fights it (Kin with fists). A disguised Shade
    // can't attack. An enemy building: attacked (Set fire: a Shade lights it).
    if (want === null || want === 'attack') {
      const foe = this.enemyAt(x, y);
      if (foe) {
        // Step 154: Shades in disguise or on their Lookout mark it instead.
        const eyes = want === null ? this.ofRole(ROLE_SHADE).filter((id) => { const u = this.world.units.byId(id)!; return u.disguisedAs >= 0 || u.lookout; }) : [];
        if (eyes.length) this.world.issue({ kind: 'mark', ids: eyes, unit: foe.id });
        const fighters = [...war, ...kinIds].filter((id) => { const u = this.world.units.byId(id); return !!u && !eyes.includes(id) && !(u.role === ROLE_SHADE && u.disguisedAs >= 0); });
        if (fighters.length) this.world.issue({ kind: 'attack', ids: fighters, unit: foe.id, queue });
        // She has no blow of her own: with fighters she comes up behind them, alone she walks there.
        this.herAfter(her, foe.p, queue, fighters.length ? 12 : 0);
        this.kin.markTarget(new THREE.Vector3(...(this.kin.personAt(foe.id)?.feet ?? [0, 0, 0])));
        return true;
      }
    }
    const bAt = want === null || want === 'attack' || want === 'fire' || want === 'repair' ? this.hooks.anyBuildingAt(x, y) : null;
    const theirs = !!bAt && bAt.state !== DESTROYED && this.world.units.villageOfSite(bAt) !== PLAYER_VILLAGE;
    if (want === 'fire') {
      if (bAt && theirs && isKinBuilt(bAt.type)) for (const id of this.ofRole(ROLE_SHADE)) this.world.issue({ kind: 'setFire', id, building: bAt.id });
      return !!bAt && theirs;
    }
    if (bAt && theirs && (want === 'attack' || (want === null && war.length))) {
      // Step 234 (Elliott): Shades go round behind it and set it on fire (Attack, F: with the dagger, when not disguised).
      const lights = want === null && isKinBuilt(bAt.type) && bAt.progress > 0 ? this.ofRole(ROLE_SHADE) : [];
      for (const id of lights) this.world.issue({ kind: 'setFire', id, building: bAt.id, queue });
      // Step 154: what can't be lit (a Spirit Circle), Shades in disguise steal from.
      const spies = want === null && !lights.length ? this.ofRole(ROLE_SHADE).filter((id) => this.world.units.byId(id)!.disguisedAs >= 0) : [];
      if (spies.length) {
        if (this.world.units.stealable({ village: PLAYER_VILLAGE }, bAt)) this.world.issue({ kind: 'steal', ids: spies, building: bAt.id, queue });
        else this.no('Nothing to burn or to learn there');
      }
      const fighters = (want === 'attack' ? [...war, ...kinIds] : war).filter((id) => { const u = this.world.units.byId(id); return !!u && !lights.includes(id) && !(u.role === ROLE_SHADE && u.disguisedAs >= 0); });
      if (fighters.length) this.world.issue({ kind: 'attack', ids: fighters, building: bAt.id, queue });
      const g = her.length ? this.cam.screenToGround(x, y, this._g) : null;
      if (g) this.herAfter(her, this.toSphere(g), queue, 12);
      return true;
    }
    // Repair (or right-click your burning building): Kin put the fire out, then mend it with wood.
    if (bAt && !theirs && kinIds.length && (want === 'repair' || (want === null && bAt.fire > 0))) {
      this.world.issue({ kind: 'repair', ids: kinIds.filter((id) => this.world.units.byId(id)?.type === KIN), building: bAt.id, queue });
      return true;
    }
    if (want === 'repair') return false;
    // A practice dummy: the warriors attack it (each with its own blow, at its own reach); Kin walk to it.
    if (war.length && (want === null || want === 'attack' || want === 'amove')) {
      const dm = this.dummyAt(x, y);
      if (dm >= 0) {
        this.world.issue({ kind: 'attack', ids: war, dummy: dm, queue });
        const at = this.kin.dummyAt.get(dm);
        if (kinIds.length && at) this.world.issue({ kind: 'moveUnits', ids: kinIds, target: this.toSphere(at), queue });
        if (at) this.herAfter(her, this.toSphere(at), queue, 6);
        return true;
      }
    }
    // Step 14d: your finished Watch Tower: the nearest warrior climbs to its platform, the rest guard its foot.
    // Step 54: your Spiritcaller climbs in herself (the warriors then guard its foot).
    if (!want && (war.length || her.length)) {
      const tower = this.hooks.towerAt(x, y);
      if (tower) {
        this.world.issue({ kind: 'postTower', ids: [...her, ...war], tower: tower.id, queue });
        if (given([...her, ...war])) return true;
      }
    }
    // Step 64: the Hall of the First Ones: your Spiritcaller goes up to its altar and prays (once a match).
    if (!want && her.length && this.hooks.hallAt(x, y)) {
      const H = this.world.units.hall;
      if (H && H.used[PLAYER_VILLAGE]) this.no('Your tribe has already been blessed at the Hall of the First Ones');
      else {
        this.toHall(her[0]);
        if (given(her)) return true;
      }
    } else if (!want && !her.length && this.hooks.hallAt(x, y)) this.say('Only your Spiritcaller can be blessed at the Hall of the First Ones');
    // Step 65: the Sky Stone: the Kin go and hammer at it (it breaks open in the end).
    if (!want && this.hooks.skyAt(x, y)) {
      // Step 133: say what happens (the work takes minutes, and only Kin can do it).
      const hands = this.ofRole(ROLE_KIN).filter((id) => !aboard.includes(id));
      if (!hands.length) this.no('Only Kin can crack the Sky Stone open');
      else {
        this.world.issue({ kind: 'crack', ids: hands, queue });
        this.say(crackingText(this.world.units.sky, hands.length));
        if (given(hands)) return true;
      }
    }
    // Step 62: a Watcher Head: they kneel and pray there (it gives a spell charge); not while it sleeps. Step 217
    // (Elliott): anyone can, not only Kin.
    const head = want ? -1 : this.hooks.headAt(x, y);
    if (head >= 0) {
      const all = ids.filter((id) => !aboard.includes(id));
      this.toHead(head, all, queue);
      if (given(all)) return true;
    }
    // Step 12a: your Spirit Circle: the Kin pray there.
    if (!want && kinIds.length && this.onCircle(x, y)) {
      this.world.issue({ kind: 'pray', ids: kinIds, queue });
      if (given(kinIds)) return true;
    }
    // The Food web (Elliott): anyone but Kin rests at a Campfire of yours. (Kin sent there walk up to it.)
    const folk = want ? [] : ids.filter((id) => { const u = this.world.units.byId(id); return !aboard.includes(id) && !!u && isWarrior(u); }), fire = folk.length ? this.hooks.fireAt(x, y) : 0;
    if (fire) {
      const by = this.world.units.hearths.get(fire)?.by.filter((id) => id) ?? [], fresh = folk.filter((id) => !by.includes(id)).length, room = BUILD.fireFolk - by.length;
      if (fresh && room <= 0) this.no(`Every place at this Campfire is taken (${BUILD.fireFolk})`);
      else if (fresh > room) this.say(`Room for only ${room} more at this Campfire`);
      this.world.issue({ kind: 'fireside', ids: folk, fire });
      if (given(folk)) return true;
    }
    // A finished lodge of yours: the Kin go and train there (the warriors walk to it).
    if (!want && kinIds.length) {
      const lodge = this.hooks.lodgeAt(x, y);
      if (lodge) {
        const q = this.world.units.queueOf(lodge.id);
        const most = queueMaxOf(lodge.type - LODGE_SHIELD);
        const room = most - (q?.ids.length ?? 0);
        const fresh = kinIds.filter((id) => !(q?.ids.includes(id)) && this.world.units.byId(id)?.role === 0);
        if (room <= 0) this.no(`${this.hooks.lodgeName(lodge.type)}'s line is full (${most})`);
        else if (fresh.length > room) this.say(`Only ${room} more can join the line at ${this.hooks.lodgeName(lodge.type)}`);
        if (fresh.length && room > 0) this.world.issue({ kind: 'trainAt', ids: fresh, lodge: lodge.id, queue });
        if (given(kinIds)) return true;
      }
    }
    // Step 130: a finished Hut of yours: as many as it has beds for go inside; the rest walk up to it. Step 205: warriors
    // guard it, and go before Kin.
    if (!want) {
      const hut = this.hooks.homeAt(x, y);
      const at = hut ? this.cam.screenToGround(x, y, this._g) : null;
      const goers = ids.filter((id) => this.world.units.byId(id)?.type === KIN && !aboard.includes(id));
      if (hut && at && goers.length) {
        const c = this.toSphere(at);
        const far = (id: number): number => {
          const p = this.world.units.byId(id)!.p;
          return (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
        };
        goers.sort((a, b) => far(a) - far(b) || a - b);
        const U = this.world.units, fights = (id: number): boolean => isWarrior(U.byId(id)!);
        const guards = goers.filter(fights).slice(0, Math.max(0, hut.beds - U.guards(hut.id)));
        const go = [...guards, ...goers.filter((id) => !fights(id)).slice(0, Math.max(0, hut.beds - U.staying(hut.id) - guards.length))];
        const others = ids.filter((id) => !go.includes(id) && !aboard.includes(id));
        if (go.length) this.world.issue({ kind: 'enterHut', ids: go, hut: hut.id });
        if (others.length) this.world.issue({ kind: 'moveUnits', ids: others, target: c, queue });
        return true;
      }
    }
    // Step 9b: a Hut plot or unfinished Hut: help build it (Kin only).
    const site = want || !kinIds.length ? -1 : this.hooks.siteAt(x, y);
    if (site >= 0) {
      this.world.issue({ kind: 'build', ids: kinIds, site, queue });
      if (given(kinIds)) return true;
    }
    // Logs on the ground: the Kin carry them to the nearest Storehouse.
    const heap = want || !kinIds.length || site >= 0 ? null : this.heapAt(x, y);
    if (heap) {
      this.world.issue({ kind: 'gather', ids: kinIds, grove: HEAP_ID + heap.id, queue });
      if (given(kinIds)) return true;
    }
    const tree = (want !== null && want !== 'chop') || !kinIds.length || site >= 0 ? -1 : this.treeAt(x, y);
    if (tree >= 0) {
      this.world.issue({ kind: 'chop', ids: kinIds, tree, queue });
      this.markers.markTree(tree);
      if (given(kinIds)) return true;
    }
    if (want === 'chop') return tree >= 0;
    // Step 152: Guard, then your Spiritcaller: they go where she goes and fight off whoever comes near her.
    const ward = want === 'guard' ? this.herAt(x, y) : null;
    if (ward && war.length) {
      this.world.issue({ kind: 'guard', ids: war, target: [ward.p[0], ward.p[1], ward.p[2]], her: true, queue });
      this.say(war.length > 1 ? `${war.length} warriors guard your Spiritcaller` : 'It guards your Spiritcaller');
      return true;
    }
    const g = this.cam.screenToGround(x, y, this._g);
    if (!g) return false;
    const target = this.toSphere(g);
    if (want === 'attack' || want === 'amove' || want === 'guard' || want === 'patrol') {
      this.world.issue({ kind: want === 'guard' ? 'guard' : want === 'patrol' ? 'patrol' : 'attackMove', ids: war, target, queue });
      if (kinIds.length && site < 0 && tree < 0) this.world.issue({ kind: 'moveUnits', ids: kinIds, target, queue });
      this.herAfter(her, target, queue, 8);
    } else this.world.issue({ kind: 'moveUnits', ids: rest, target, queue });
    this.kin.markTarget(g);
    return true;
  }

  /** Step 217: people sent to pray at a Watcher Head: says why not when it sleeps, or when they cannot walk there. */
  toHead(head: number, ids: readonly number[], queue: boolean): void {
    const U = this.world.units, H = U.heads, h = H.list[head], spring = U.springs.list[head - SPRING_ID];
    if (spring && ids.length) return this.toSpring(spring, ids, queue);
    if (!h || !ids.length) return;
    if (!H.awake(h)) return this.no(`The Watcher Head sleeps (it wakes in ${Math.max(1, Math.ceil((h.sleepUntil - this.world.tick) / 600))} min)`);
    const land = queue ? null : walkTo(this.world, h.point);
    const go = ids.filter((id) => { const u = U.byId(id); return !!u && (!land || land[u.point] === 1 || u.floatT > this.world.tick); });
    if (!go.length) return this.no('There is no way to that Watcher Head on foot: go by canoe or balloon, or raise a path to it');
    this.world.issue({ kind: 'worship', ids: go, head, queue });
    // Step 208: a great spell is not handed over whole.
    const s = H.showing(h), n = go.length;
    this.say(`${n === 1 ? 'One goes' : `${n} go`} to pray for ${isGreat(s) ? 'a quarter of the mana for ' : ''}${SPELLS[s].name}${n < ids.length ? ` (${ids.length - n} cannot walk there)` : ''}`);
  }

  /** Step 280: people sent to take a Spirit Spring: says why not when it is theirs already, or when they cannot walk there. */
  private toSpring(s: Spring, ids: readonly number[], queue: boolean): void {
    const U = this.world.units;
    if (!U.springs.wants(s, PLAYER_VILLAGE)) return this.no('This Spirit Spring is yours already');
    const land = queue ? null : walkTo(this.world, U.springs.beside(s, U.graph));
    const go = ids.filter((id) => { const u = U.byId(id); return !!u && (!land || land[u.point] === 1 || u.floatT > this.world.tick); });
    if (!go.length) return this.no('There is no way to that Spirit Spring on foot: go by canoe or balloon, or raise a path to it');
    this.world.issue({ kind: 'worship', ids: go, head: SPRING_ID + s.id, queue });
    const n = go.length;
    this.say(`${n === 1 ? 'One goes' : `${n} go`} to pray at the Spirit Spring${n < ids.length ? ` (${ids.length - n} cannot walk there)` : ''}`);
  }

  /** Step 217: your Spiritcaller sent to pray at the Hall: its rock is too steep to walk up, and that is said. */
  private toHall(id: number): void {
    const u = this.world.units.byId(id), H = this.world.units.hall;
    if (!u || !H) return;
    this.world.issue({ kind: 'hallPray', id });
    if (walkTo(this.world, H.point)[u.point] !== 1 && u.floatT <= this.world.tick) this.say('The rock of the Hall is too steep to climb: get up there by balloon, Spirit Step or Rising Path');
  }

  /** Step 217: the rings under a clicked Watcher Head or the Hall: the nearest idle Kin sent there, everyone called back, your Spiritcaller sent. */
  siteAct(site: string, id: string): void {
    const U = this.world.units;
    if (id === 'hall') {
      const her = U.list.find((u) => u.type === CALLER && u.village === PLAYER_VILLAGE && u.state === ALIVE && !u.phantomT);
      if (!her) this.no('Your Spiritcaller is not here now');
      else if (her.vessel) this.no('Your Spiritcaller is aboard: land first');
      else this.toHall(her.id);
      return;
    }
    const no = Number(site.slice(1)), spring = U.springs.list[no - SPRING_ID], h = spring ?? U.heads.list[no];
    if (!h) return;
    if (id === 'headback') {
      const there = atSite(this.world, PLAYER_VILLAGE, HEAD_RULES.idBase + no), kin = there.filter((u) => u.type === KIN && !isWarrior(u)).map((u) => u.id), others = there.filter((u) => !kin.includes(u.id)).map((u) => u.id);
      if (kin.length) this.world.issue({ kind: 'wander', ids: kin, on: true });
      if (others.length) this.world.issue({ kind: 'stop', ids: others });
      return;
    }
    const d = (u: Unit): number => (u.p[0] - h.p[0]) ** 2 + (u.p[1] - h.p[1]) ** 2 + (u.p[2] - h.p[2]) ** 2;
    const idle = U.list.filter((u) => this.idleKin(u)), land = walkTo(this.world, spring ? U.springs.beside(spring, U.graph) : h.point), can = idle.filter((u) => land[u.point] === 1);
    if (!idle.length) return this.no('No idle Kin: choose anyone and right-click it');
    this.toHead(no, (can.length ? can : idle).sort((a, b) => d(a) - d(b) || a.id - b.id).slice(0, id === 'head5' ? 5 : 1).map((u) => u.id), false);
  }

  /** Step 217: whether the selected people have business at an ancient site ('w' and a head's id, or 'hall'): the word beside the mouse. */
  siteOrder(site: string): '' | 'Pray' | 'Be blessed' {
    const U = this.world.units, able = this.movers().filter((id) => !U.byId(id)?.vessel);
    if (site === 'hall') return U.hall && !U.hall.used[PLAYER_VILLAGE] && able.some((id) => U.byId(id)?.type === CALLER) ? 'Be blessed' : '';
    const spring = U.springs.list[Number(site.slice(1)) - SPRING_ID];
    if (spring) return able.length && U.springs.wants(spring, PLAYER_VILLAGE) ? 'Pray' : '';
    const h = U.heads.list[Number(site.slice(1))];
    return h && able.length && (!this.hooks.seen(h.point) || U.heads.awake(h)) ? 'Pray' : '';
  }

  /** Step 152: your Spiritcaller, if she is under a screen point (within 30 px of her middle). */
  private herAt(x: number, y: number): Unit | null {
    for (const p of this.hooks.points()) {
      if ((p.x - x) ** 2 + (p.y - y) ** 2 >= 30 * 30) continue;
      const u = this.world.units.byId(p.id);
      if (u && u.type === CALLER && u.village === PLAYER_VILLAGE && u.state === ALIVE) return u;
    }
    return null;
  }

  /** Step 133: your Spiritcaller goes after the fighters: to `behind` metres short of the target on her side of it (not at all when she is nearer). */
  private herAfter(her: readonly number[], target: readonly number[], queue: boolean, behind: number): void {
    const u = her.length ? this.world.units.byId(her[0]) : undefined;
    if (!u) return;
    const d = [0, 1, 2].map((k) => u.p[k] - target[k]);
    const far = Math.hypot(d[0], d[1], d[2]), back = unitsFromCm(behind * 100);
    if (far <= back) return;
    const t = this._v.set(target[0] + (d[0] * back) / far, target[1] + (d[1] * back) / far, target[2] + (d[2] * back) / far);
    this.world.issue({ kind: 'moveUnits', ids: [u.id], target: this.toSphere(t), queue });
  }

  /**
   * Step 17a (Alt held since step 133): a right-drag with your people selected draws their front line, from (x0, y0) to (x1, y1): they line up
   * along it, facing away from where they stand (warriors with Shieldbearers in front). Shift queues it.
   */
  lineOrder(x0: number, y0: number, x1: number, y1: number, queue: boolean): boolean {
    const ids = this.movers().filter((id) => !this.world.units.byId(id)?.vessel);
    const a = this.cam.screenToGround(x0, y0, new THREE.Vector3());
    const b = this.cam.screenToGround(x1, y1, new THREE.Vector3());
    if (!ids.length || !a || !b) return false;
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const target = this.toSphere(mid);
    const lineEnd = this.toSphere(b);
    this.world.issue({ kind: 'moveUnits', ids, target, lineEnd, queue });
    this.kin.markTarget(mid);
    this.mode = null;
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
    const ids = this.movers();
    if (ids.length) this.world.issue({ kind: 'stop', ids });
    this.mode = null;
  }

  /** Step 12a: Pray: the selected Kin (not warriors) kneel at the Spirit Circle. */
  pray(): void {
    const ids = this.own().filter((id) => !isWarrior(this.world.units.byId(id) as Unit));
    if (ids.length) this.world.issue({ kind: 'pray', ids, queue: this.shift });
    this.mode = null;
  }

  /** Step 12a: whether a screen point is on your Spirit Circle (within its stones, about 7 m). */
  private onCircle(x: number, y: number): boolean {
    // 13a-fix: the building picker first (a lodge in front of the circle takes the click); the ground only when no building is hit.
    const hit = this.hooks.circleAt(x, y);
    if (hit !== null) return hit;
    const c = this.world.units.circleCentreOf(PLAYER_VILLAGE);
    const g = c && this.cam.screenToGround(x, y, this._g);
    if (!c || !g) return false;
    const d = this._v.set(c[0], c[1], c[2]).normalize().multiplyScalar(g.length());
    return d.distanceTo(g) < 7;
  }

  /** L (Elliott): home, to the nearest Spirit Circle of their tribe; Kin are idle there. */
  life(): void {
    const ids = this.own();
    if (ids.length) this.world.issue({ kind: 'sendHome', ids });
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

  /** Step 17d: saved camera views (F5-F8). */
  private readonly views: { dir: THREE.Vector3; alt: number }[] = [];

  private callerAt = -1e9;

  /** Step 17d: F4: your Spiritcaller selected (pressed again: the camera centres on her; step 102: twice quickly: it stays with her). */
  selectCaller(): void {
    const quick = performance.now() - this.callerAt < 450;
    this.callerAt = performance.now();
    const c = livingCaller(this.world.units.list, PLAYER_VILLAGE);
    if (!c) {
      this.say('Your Spiritcaller is not here now');
      return;
    }
    const again = this.kin.selected.size === 1 && this.kin.selected.has(c.id);
    this.kin.selected.clear();
    this.kin.selected.add(c.id);
    if (quick) {
      const id = c.id;
      this.cam.startFollow(() => {
        const u = this.world.units.byId(id);
        // Down or thrown: the camera waits where she lies.
        return u && u.state !== DEAD && u.state !== DROWNED ? this.follower.set(u.p[0], u.p[1], u.p[2]).normalize() : null;
      });
      this.say('The camera stays with your Spiritcaller: move it to let go');
    } else if (again) this.centreOn([c.id]);
    this.mode = null;
  }

  private readonly follower = new THREE.Vector3();

  /** Step 17c: whether a warrior of yours is idle (no order of its own, not on a tower or in a line). */
  private idleWarrior(u: Unit): boolean {
    return this.isOwn(u) && isWarrior(u) && u.order === ORDER_NONE && !u.onTower && !u.tower && !u.vessel && !u.board && !u.inside && !u.foeU && !u.foeB && !u.chantOn && !u.chant && !u.listen && !u.lookout;
  }

  /** Step 17c: select all your warriors (F2), or only the idle ones (F3; pressed again, centres on them). */
  army(idleOnly: boolean): void {
    const ids = this.world.units.list.filter((u) => (idleOnly ? this.idleWarrior(u) : this.isOwn(u) && isWarrior(u) && !u.onTower)).map((u) => u.id);
    if (!ids.length) return;
    const same = ids.length === this.kin.selected.size && ids.every((id) => this.kin.selected.has(id));
    this.kin.selected.clear();
    for (const id of ids) this.kin.selected.add(id);
    if (same) this.centreOn(ids);
    this.mode = null;
  }

  /** A Kin of yours with nothing to do (as the banners count them). */
  private idleKin(u: Unit): boolean {
    return this.isOwn(u) && u.role === ROLE_KIN && !u.log && !u.vessel && (u.order === ORDER_WANDER || u.order === ORDER_NONE);
  }

  /**
   * F1, or `.` (the Kin's banner does the same). Step 102 (Elliott): each press adds one more idle Kin to the selection, the
   * nearest to the middle of the view first (three presses: three Kin, ready to send to a lodge). A selection of
   * anything else starts afresh. `all` (Shift): every idle Kin near the middle of the view at once.
   */
  nextIdle(all = false): void {
    const units = this.world.units, sel = this.kin.selected;
    for (const id of [...sel]) {
      const u = units.byId(id);
      if (!u || !this.idleKin(u)) {
        sel.clear();
        break;
      }
    }
    this.mode = null;
    const mid = this.cam.rig.focus.clone().normalize();
    const far = (u: Unit): number => this._v.set(u.p[0], u.p[1], u.p[2]).normalize().distanceTo(mid) * R;
    const left = units.list.filter((u) => this.idleKin(u) && !sel.has(u.id)).map((u) => ({ id: u.id, d: far(u) })).sort((a, b) => a.d - b.d || a.id - b.id);
    if (!left.length) {
      this.say(sel.size ? `All ${sel.size} idle Kin are selected` : 'No idle Kin');
      return;
    }
    const view = Math.max(35, this.cam.rig.screenGroundSpan() * 0.75);
    if (all) {
      const near = left.filter((k) => k.d <= view);
      if (near.length) {
        for (const k of near) sel.add(k.id);
        this.say(`${sel.size} idle Kin selected`);
        return;
      }
    }
    // The first one: the camera goes there only when it is out of view.
    if (!sel.size && left[0].d > view) this.centreOn([left[0].id]);
    sel.add(left[0].id);
  }

  /** Step 194: someone of yours of this kind (0 Kin, 1-4 warriors) with nothing to do. */
  private idleOf(u: Unit, role: number): boolean {
    return role === ROLE_KIN ? this.idleKin(u) : u.role === role && this.idleWarrior(u);
  }

  /** Step 194: who the banners' "On screen" counts: those standing in the window. */
  private lookInView(): void {
    this.inView.clear();
    if (this.banners.scope !== 'screen') return;
    for (const q of this.kin.screenPositions(this.cam.camera, innerWidth, innerHeight)) if (q.x >= 0 && q.y >= 0 && q.x <= innerWidth && q.y <= innerHeight) this.inView.add(q.id);
  }

  /** Step 194: how many of each kind there are, idle, and chosen. */
  private countBanners(): void {
    const all = this.banners.scope === 'planet', rows: BannerRow[] = [0, 1, 2, 3, 4].map(() => ({ count: 0, idle: 0, chosen: 0 })), owned = [0, 0, 0, 0, 0];
    this.lookInView();
    for (const u of this.world.units.list) {
      if (!this.isOwn(u) || u.type !== KIN || u.role < 0 || u.role > 4) continue;
      owned[u.role]++;
      const r = rows[u.role];
      if (this.kin.selected.has(u.id)) r.chosen++;
      if (!all && !this.inView.has(u.id)) continue;
      r.count++;
      if (this.idleOf(u, u.role)) r.idle++;
    }
    this.banners.update(PLAYER_VILLAGE % 4, rows, owned);
    const her = livingCaller(this.world.units.list, PLAYER_VILLAGE), back = this.world.units.callerReturn(PLAYER_VILLAGE);
    if (her || back >= 0) this.hadHer = true;
    this.banners.caller(PLAYER_VILLAGE % 4, !this.hadHer ? null : { alive: !!her, backIn: her || back < 0 ? -1 : back / 10, doing: her ? callerDoing(her) : '', chosen: !!her && this.kin.selected.has(her.id) });
  }

  /** Step 224: those the banners chose as "idle or busy", until they get an order: the next click adds to them. */
  private readonly picked = new Set<number>();

  /** Step 224: an order went to people: the next click on a banner starts afresh when they are at work. */
  ordered(): void {
    this.picked.clear();
  }

  /** Step 269 (Elliott): Shift + click on any banner adds to everyone of yours who is chosen, your Spiritcaller too, busy or not. */
  private keepChosen(): void {
    const sel = this.kin.selected, mine = new Set(this.pickable(this.movers()));
    for (const id of [...sel]) if (!mine.has(id)) sel.delete(id);
    for (const id of sel) this.picked.add(id);
  }

  /** Step 269 (Elliott): Shift + click on your Spiritcaller's banner: chosen together with the others, or taken out again. */
  callerTap(): void {
    const her = this.world.units.list.find((u) => u.type === CALLER && u.village === PLAYER_VILLAGE && u.state === ALIVE && !u.phantomT);
    if (!her) {
      this.say('Your Spiritcaller is not here now');
      return;
    }
    this.mode = null;
    this.keepChosen();
    if (this.kin.selected.delete(her.id)) this.picked.delete(her.id);
    // (Step 241: up on a Watch Tower she is chosen alone, or an order for the others would bring her down.)
    else if (her.onTower && this.kin.selected.size) this.say('Your Spiritcaller is up on a tower: call her down first');
    else {
      this.kin.selected.add(her.id);
      this.picked.add(her.id);
    }
    this.countBanners();
  }

  /**
   * Step 194 (Elliott): a banner clicked: the nearest idle one of that kind is chosen, the next click adds one more, and
   * so on over several banners; `all` (Shift): every idle one of the kind, added to whoever is chosen. Without Shift a
   * selection with anyone busy in it starts afresh. "On screen" chooses only from those in view. Step 224: `anyone`: the nearest, idle or busy (not those aboard
   * a canoe or balloon: a click on it chooses them).
   */
  bannerTap(role: number, all: boolean, anyone = false): void {
    const units = this.world.units, sel = this.kin.selected;
    if (all) this.keepChosen();
    else if (!bannerAdds(sel, this.picked, (id) => {
      const u = units.byId(id);
      return !!u && u.type === KIN && this.idleOf(u, u.role);
    })) sel.clear();
    for (const id of this.picked) if (!sel.has(id)) this.picked.delete(id);
    this.mode = null;
    this.lookInView();
    const mid = this.cam.rig.focus.clone().normalize(), here = this.banners.scope === 'screen';
    const far = (u: Unit): number => this._v.set(u.p[0], u.p[1], u.p[2]).normalize().distanceTo(mid) * R;
    const kind = units.list.filter((u) => this.isOwn(u) && u.role === role && !u.vessel && !u.onTower && (!here || this.inView.has(u.id))).map((u) => ({ id: u.id, idle: this.idleOf(u, role), d: far(u) }));
    const add = bannerPick(kind, sel, anyone, all);
    const names = ['Kin', 'Shieldbearers', 'Emberthrowers', 'Truthsingers', 'Shades'], where = here ? ' on screen' : '';
    if (!add.length) {
      const have = [...sel].some((id) => units.byId(id)?.role === role);
      if (anyone) this.say(have ? `Every one of your ${names[role]}${where} is chosen` : `None of your ${names[role]} can be chosen${where}`);
      else this.say(have ? `Every idle one of your ${names[role]} is chosen` : `None of your ${names[role]} are idle${where}. Click the number on the banner for the nearest busy one`);
      return;
    }
    // The first one: the camera goes there only when it is out of view.
    if (!sel.size && add[0].d > Math.max(35, this.cam.rig.screenGroundSpan() * 0.75)) this.centreOn([add[0].id]);
    for (const k of add) {
      sel.add(k.id);
      if (anyone) this.picked.add(k.id);
    }
    this.countBanners();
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
      else {
        this.kin.selected.clear();
        this.vessel = 0;
      }
      return;
    }
    if (e.code === 'Period' && !e.repeat) {
      this.nextIdle(e.shiftKey);
      return;
    }
    // Step 17d: F1 the next idle Kin, F2 the whole army, Comma the idle warriors, F4 your Spiritcaller (twice:
    // centre on them); F5-F8 fly to a saved view, Shift+F5-F8 saves the view there.
    if (!this.debug && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) {
      if (e.code === 'F1') {
        e.preventDefault();
        this.nextIdle(e.shiftKey);
        return;
      }
      if (e.code === 'F2' || e.code === 'Comma') {
        e.preventDefault();
        this.army(e.code === 'Comma');
        return;
      }
      if (e.code === 'F4') {
        e.preventDefault();
        this.selectCaller();
        return;
      }
      const fm = /^F([5-8])$/.exec(e.code);
      if (fm) {
        e.preventDefault();
        const n = Number(fm[1]);
        if (e.shiftKey) {
          this.views[n] = { dir: this.cam.rig.focus.clone().normalize(), alt: this.cam.rig.targetAltitude };
          this.say(`View saved to F${n}`);
        } else if (this.views[n]) this.cam.rig.flyTo(this.views[n].dir, this.views[n].alt);
        else this.say(`No view saved on F${n} yet: Shift+F${n} saves this one`);
        return;
      }
    }
    const dm = /^Digit([1-9])$/.exec(e.code);
    if (dm && (e.ctrlKey || e.altKey) && e.shiftKey) {
      // Step 50 (Elliott; the plain digits are the spells now): Ctrl+Shift+1-9 makes this selection group n. In a
      // window Chrome keeps Ctrl+1-9 for its tabs (only full screen, with the keyboard locked, hands them to the
      // page), so Alt+Shift+1-9 does the same (step 9b).
      e.preventDefault();
      this.groups[Number(dm[1])] = this.movers();
      this.groupSet = { n: Number(dm[1]), how: e.ctrlKey ? 'ctrl' : 'alt', t: performance.now() };
      return;
    }
    if (dm && (e.ctrlKey || e.altKey) && !e.repeat) {
      // Step 50: Ctrl+1-9 (Alt+1-9 in a window) selects group n; twice quickly flies the camera to it.
      e.preventDefault();
      const n = Number(dm[1]);
      const all = (this.groups[n] ?? []).filter((id) => this.world.units.list.some((u) => u.id === id && u.state === ALIVE)), g = this.pickable(all);
      if (all.length && !g.length) this.say(`Group ${n} is up on Watch Towers: click a tower to choose who is there`);
      if (!g.length) return;
      this.kin.selected.clear();
      for (const id of g) this.kin.selected.add(id);
      const now = performance.now();
      if (this.lastGroup.n === n && now - this.lastGroup.t < 450) this.centreOn(g);
      this.lastGroup = { n, t: now };
      this.mode = null;
      return;
    }
    // Step 11a, debug: F7 controls the rival tribe instead of yours (and back); F8 gives the rival a test army next to
    // its village (Shift+F8: yours).
    if (this.debug && (e.code === 'F7' || e.code === 'F8')) {
      e.preventDefault();
      if (e.code === 'F7') {
        setPlayerVillage(PLAYER_VILLAGE === 0 ? 1 : 0);
        this.kin.selected.clear();
        this.say(PLAYER_VILLAGE ? 'Controlling the rival tribe' : 'Controlling your own tribe');
      } else this.testArmy(e.shiftKey ? PLAYER_VILLAGE : PLAYER_VILLAGE === 0 ? 1 : 0);
      return;
    }
    if (this.debug) return; // the old debug keys (in main) use the digits, C, H, S...
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || !this.movers().length) return;
    // Step 50 (Elliott): H stop, G attack-move, Z hold (WASD is the camera); village life moved to L, guard to T.
    if (e.code === 'KeyH') this.stop();
    else if (e.code === 'KeyL') this.life();
    else if (e.code === 'KeyP') this.pray();
    else if (e.code === 'KeyM') this.setMode('move');
    else if (e.code === 'KeyC') this.setMode('chop');
    // Step 11a: R Repair (Kin), K Chant (Truthsingers), B Set fire (only Shades selected).
    else if (e.code === 'KeyR' && !this.hooks.placing() && this.ofRole(ROLE_KIN).length) this.setMode('repair');
    else if (e.code === 'KeyK' && this.ofRole(ROLE_SINGER).length) this.chant();
    else if (e.code === 'KeyB' && this.shadeOnly()) this.setMode('fire');
    else if (e.code === 'KeyU' && this.ofRole(ROLE_SHADE).length) this.lookout(e.shiftKey);
    else if (e.code === 'KeyO' && this.ofRole(ROLE_SHADE).length) this.autoScout();
    else if (e.code === 'KeyY' && this.ofRole(ROLE_SHADE).length) this.setMode('mark');
    // Step 10b: the warriors' orders.
    else if (this.warriors().length) {
      if (e.code === 'KeyF') this.setMode('attack');
      else if (e.code === 'KeyG') this.setMode('amove');
      else if (e.code === 'KeyT') this.setMode('guard');
      else if (e.code === 'KeyX') this.setMode('patrol'); // step 102
      else if (e.code === 'KeyZ') this.hold();
      else if (e.code === 'KeyV') this.disguise(e.shiftKey);
      else if (e.code === 'KeyN') this.sneak();
    }
  }

  /** Step 11a, debug: a test army for a village, a little way out from its centre towards the planet's middle line. */
  private testArmy(v: number): void {
    const c = this.world.units.villagePos(v);
    const n = new THREE.Vector3(c[0], c[1], c[2]).normalize();
    const side = new THREE.Vector3(0, 1, 0).cross(n);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    const at = n.clone().addScaledVector(side, 40 / 200).normalize().multiplyScalar(SPHERE_UNITS);
    const t: [number, number, number] = [Math.round(at.x), Math.round(at.y), Math.round(at.z)];
    for (const [role, count] of [[ROLE_SHIELD, 10], [ROLE_EMBER, 6], [ROLE_SINGER, 3], [ROLE_SHADE, 2]] as const)
      this.world.issue({ kind: 'spawnArmy', village: v, role, count, at: t });
    this.say(`Test army for ${v === PLAYER_VILLAGE ? 'you' : 'the rival'}: 10 Shieldbearers, 6 Emberthrowers, 3 Truthsingers, 2 Shades`);
  }

  /** Per frame: markers, the cursor, and (a few times a second) the interface numbers. */
  update(dt: number): void {
    this.leaveWatch();
    // Step 133: another tribe's unit picked to look at: its orders are its own business.
    const looking = this.kin.selected.size === 1 && this.world.units.byId([...this.kin.selected][0])?.village !== PLAYER_VILLAGE;
    this.markers.update(this.world, looking && !this.debug ? NOBODY : this.kin.selected, this.shift, dt, this.hooks.store());
    if (this.sayT > 0) {
      this.sayT -= dt;
      if (this.sayT <= 0) this.sayEl.style.opacity = '0';
    }
    if (this.frame++ % 6) return;
    // The cursor: an axe over a tree, a ring over the ground, while your Kin are selected.
    this.ownSel.clear();
    this.selKinds.fill(0);
    for (const u of this.world.units.list)
      if (this.kin.selected.has(u.id) && this.isOwn(u)) {
        this.ownSel.add(u.id);
        this.selKinds[isWarrior(u) ? u.role : 0]++;
      }
    const warSel = this.selKinds[1] + this.selKinds[2] + this.selKinds[3] + this.selKinds[4];
    let want = '';
    // Step 10b: a spear point over a dummy (warriors selected), or with Attack / Attack-move waiting.
    const overDummy = warSel > 0 && this.pointer.x >= 0 && this.mode !== 'chop' && this.mode !== 'move' && this.mode !== 'guard' && this.mode !== 'patrol' && this.dummyAt(this.pointer.x, this.pointer.y) >= 0;
    // Step 212: a canoe or balloon they can climb into.
    if (this.pointer.x >= 0 && !this.mode && !this.hooks.placing() && this.hooks.hoverOrder() === 'Climb in') want = CURSOR_BOARD;
    else if (this.ownSel.size && this.pointer.x >= 0 && !this.hooks.placing() && (overDummy || this.mode === 'attack' || this.mode === 'amove' || this.mode === 'patrol' || this.mode === 'fire' || this.mode === 'mark' || (!this.mode && this.enemyAt(this.pointer.x, this.pointer.y)))) want = CURSOR_ATTACK;
    else if (this.ownSel.size && this.mode === 'repair') want = CURSOR_BUILD;
    else if (this.ownSel.size && this.pointer.x >= 0 && !this.hooks.placing()) {
      this.hoverSite = this.mode ? -1 : this.hooks.siteAt(this.pointer.x, this.pointer.y);
      this.hoverTree = this.mode === 'move' || this.hoverSite >= 0 || GOODS_ORDERS.has(this.hooks.hoverOrder()) ? -1 : this.treeAt(this.pointer.x, this.pointer.y);
      // 13a-fix: over your finished lodge, the Train cursor (the label beside it is the build input's).
      if (this.hooks.hoverOrder() === 'Train' && this.selKinds[0] > 0 && !this.mode) want = CURSOR_TRAIN;
      else if (this.hoverSite >= 0) want = CURSOR_BUILD;
      else if (this.hoverTree >= 0) want = CURSOR_CHOP;
      else if (GOODS_ORDERS.has(this.hooks.hoverOrder())) want = 'pointer';
      else if (this.mode !== 'chop' && this.cam.screenToGround(this.pointer.x, this.pointer.y, this._g)) want = CURSOR_MOVE;
    }
    // 13a-fix: nothing selected, over one of your buildings: the hand (a click selects it).
    if (!want && !this.ownSel.size && this.pointer.x >= 0 && this.hooks.hoverOwn()) want = 'pointer';
    if (want !== this.cursor) {
      this.cursor = want;
      this.canvas.style.cursor = want;
    }
    if (this.bannerFrame++ % 6 === 0) this.countBanners();
    this.hud.update({ wood: this.world.woods.wood[PLAYER_VILLAGE], hint: this.hooks.hint(), lead: this.hooks.lead().build ?? -1, leadSpell: this.hooks.lead().spell !== undefined, build: this.hooks.barOpen() || this.hooks.placing() || this.hooks.hint() >= 0, placing: this.hooks.placing(), placeType: this.hooks.placeType() });
  }

  /** The ground point (world) under the cursor, for tools. */
  groundAt(x: number, y: number): THREE.Vector3 | null {
    const g = this.cam.screenToGround(x, y);
    return g ? g.normalize().multiplyScalar(R) : null;
  }
}
