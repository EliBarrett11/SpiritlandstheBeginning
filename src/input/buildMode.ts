import { named } from '../ui/names';
import * as THREE from 'three/webgpu';
import type { World } from '../sim';
import { ERRAND_MARK, ERRAND_STEAL, SCOUT } from '../sim/scouting';
import { STOREHOUSE, BALLOON_HUT, CAMPFIRE, CIRCLE, DESTROYED, DOCK, HUT, isKinMade, isLodge, isYard, LODGE_SHADE, LODGE_SHIELD, PROGRESS_FULL, TOWER, maxBuildersOf, woodNeedOf, type Building, type PlaceResult } from '../sim/buildings';
import { BALLOON, VESSEL } from '../sim/vessels';
import { boarding } from './vesselPick';
import { COMBAT } from '../sim/economy';
import type { Grove, Heap } from '../sim/food';
import { GROVE_LOOKS } from '../render/groveView';
import { LAND } from '../sim/spells';
import { SPRING_ID } from '../sim/springs';
import { VISION } from '../sim/vision';
import { T_FALLEN } from '../sim/wood';
import type { SpellGhost } from '../render/spellGhost';
import { queueMaxOf } from '../sim/lodgeLine';
import { groundHeight } from '../render/planet';
import { budget } from '../ui/budget';
import { boxTop, PICK_BOXES, pickBuilding, towerBox, type PickBox, type PickItem } from './buildingPick';
import {
  CALLER,
  EVE_HOME, EVE_INSIDE, EVE_NONE, EVE_SEAT, EVE_DANCE, JOB_BRING, JOB_FETCH, JOB_GROUND, JOB_PILE, JOB_LEVEL, JOB_TREE, JOB_CUT, JOB_WAIT, JOB_WORK,
  unitsFromCm, DO_PRAY, ORDER_ACT, ORDER_BUILD, ORDER_CHOP, ORDER_GATHER, ORDER_HAUL, ORDER_MOVE, ORDER_NONE, ORDER_TASK, ORDER_TRADE, ORDER_WANDER, type Unit,
  ORDER_ATTACK, ORDER_AMOVE, ORDER_GUARD, ORDER_STAY, ORDER_TRAIN, KIN, ALIVE, DRILL_PRACTICE, DRILL_SIT, isWarrior, ROLE_SHADE,
} from '../sim/units';
import { pointIndex, SPHERE_UNITS } from '../sim/cube';
import { BERRIES, FISHING } from '../sim/web';
import type { GameCamera } from '../render/camera';
import { litFrom, nearestFree, sourceName } from '../ui/settling';
import { hutFrame, type PlacementGhost } from '../render/hutGame';
import { lodgeScale } from '../render/hutFrame';
import type { KinView } from '../render/kin';
import { R } from '../render/terrainMath';
import { buildingMark, foreignMark, hallMark, headMark, heapMark, sourceMark, springMark, storeTowerMark, treeMark, vesselMark } from '../ui/markInfo';
import type { TradeWatch } from '../ui/tradeWatch';
import type { MarkSpec, MarkWant } from '../ui/marks';
import { TRIBE_DYES } from '../render/buildings';
import { readyVessels, yardInfo } from '../ui/yardInfo';
import { PLAYER_VILLAGE, type OrderInput } from './orders';

const REACH_FIRE = new THREE.Color(1.0, 0.55, 0.2);
/** With no source chosen, a Storehouse goes on the free one within this of the mouse (m). */
const SOURCE_NEAR_M = 60;
const REACH_SIGHT = new THREE.Color(0.95, 0.92, 0.8);

/** What a plot that can't go somewhere says (the ghost's tooltip). */
const REASONS: Record<Exclude<PlaceResult, 'ok'>, string> = {
  circle: 'You already have a Spirit Circle (one at a time)',
  area: 'Outside your land: build nearer your other buildings',
  edge: 'Nothing can be built on this small patch: try a few steps away',
  water: 'Too close to the water',
  steep: 'Too steep, even for the Kin to flatten',
  level: 'Too steep, even for the Kin to flatten',
  tree: 'A tree is in the way',
  boulder: 'A boulder is in the way',
  occupied: 'Overlapping another building',
  walkway: 'Too close to another building: leave room to walk between',
  shore: 'The front half must reach the water',
  shallow: 'The pier end needs deeper water',
  cliff: 'The shore is too high above the water',
  facing: 'Turn the plot',
  source: 'A Storehouse stands on a Food Source: the light shows where',
  taken: 'This Food Source has a Storehouse already',
  region: 'Only in the regions of your Storehouses',
  full: 'No more Huts here: take another Food Source',
  lit: 'This region has a Campfire already',
  keep: 'Leave the Food Source free for a Storehouse',
};

/** Step 10a: the four warrior lodges (rules types 4-7): name, what each trains (one line). Step 10b: the role lines. */
export const LODGES: readonly { type: number; name: string; trains: string; one: string; many: string }[] = [
  { type: LODGE_SHIELD, name: 'Shieldbearer lodge', one: 'Shieldbearer', many: 'Shieldbearers', trains: 'Shieldbearers: the front line, shield and spear.' },
  { type: LODGE_SHIELD + 1, name: 'Emberthrower lodge', one: 'Emberthrower', many: 'Emberthrowers', trains: 'Emberthrowers: they hurl fire from their bare hands.' },
  { type: LODGE_SHIELD + 2, name: 'Truthsinger lodge', one: 'Truthsinger', many: 'Truthsingers', trains: 'Truthsingers: their chant makes enemies sit and listen.' },
  { type: LODGE_SHIELD + 3, name: 'Shade lodge', one: 'Shade', many: 'Shades', trains: 'Shades: your eyes: they see furthest, steal secrets in disguise and set fires.' },
];
/** Step 10b: a warrior's name by role (1-4). */
export const WARRIOR_NAMES = ['Kin', 'Shieldbearer', 'Emberthrower', 'Truthsinger', 'Shade'] as const;
/** A building's name in a sentence ('a Hut', 'the Shade lodge'). */
export function siteName(type: number): string {
  return isLodge(type) ? `the ${LODGES[type - LODGE_SHIELD].name}` : type === TOWER ? 'the Watch Tower' : type === DOCK ? 'the Dock' : type === BALLOON_HUT ? 'the Balloon Hut' : type === CAMPFIRE ? 'a Campfire' : type === CIRCLE ? 'the Spirit Circle' : type === STOREHOUSE ? 'the Storehouse' : 'a Hut';
}

/** A Kin's doing in a few words (the portrait's caption); `site` names what they build (default a Hut). */
export function kinDoing(u: Unit, site = 'a Hut', repair = false, staff = false): string {
  // Step 10b: training and warriors.
  if (u.order === ORDER_TRAIN) return u.inside ? `Training in ${site}` : `Waiting to train at ${site}`;
  if (u.order === ORDER_STAY) return u.shelter ? (u.inside ? 'Sheltering at home' : 'Running home from enemies') : isWarrior(u) ? (u.inside ? 'Guarding a home' : 'Going to guard a home') : u.inside ? 'Inside a home' : 'Going inside a home';
  if (u.storm) return 'Driving people out of a home';
  // Step 11a: fights.
  if (u.listen) return 'Listening to a Truthsinger';
  if (u.hearth) return u.acting ? 'Idle · at the fire' : 'Idle · going to the fire';
  if (u.order === ORDER_ACT && u.act === DO_PRAY) return `${u.self ? 'Idle · ' : ''}${u.acting ? (u.self ? 'praying' : 'Praying') : u.self ? 'going to pray' : 'Going to pray'}`;
  if (u.fireB) return u.errand === ERRAND_STEAL ? (u.acting ? 'Stealing secrets · disguised' : 'Going to steal secrets · disguised') : u.errand === ERRAND_MARK ? 'Getting near enough to mark' : u.acting ? 'Setting a fire' : 'Slipping round behind a building';
  if (u.bolt) return 'Unmasked: running for safety';
  if (u.scout) return `Scouting by itself${u.disguisedAs >= 0 ? ' · disguised' : ''}`;
  if (u.lookout) return `${u.lookT < SCOUT.settleTicks ? 'Settling on lookout' : 'On lookout, hidden'}${u.disguisedAs >= 0 ? ' · disguised' : ''}`;
  if (u.order === ORDER_ATTACK && (u.foeU || u.foeB)) {
    const disg = u.role === ROLE_SHADE && u.disguisedAs >= 0 ? ' · disguised' : '';
    return u.chant ? 'Chanting' : u.foeB ? `Attacking a building${disg}` : `Fighting${disg}`;
  }
  if (u.douse) return 'Putting out a fire';
  if (isWarrior(u)) {
    const disg = u.role === ROLE_SHADE && u.disguisedAs >= 0 ? ' · disguised' : '';
    const sneak = u.sneak ? ' · sneaking' : '';
    if (u.order === ORDER_ATTACK) return `Attacking a dummy${disg}`;
    if (u.order === ORDER_AMOVE && u.patrol) return `On patrol${disg}`;
    if (u.order === ORDER_AMOVE) return `Attack-moving${disg}`;
    if (u.order === ORDER_GUARD) return `Guarding${disg}`;
    if (u.order === ORDER_MOVE) return `Marching${sneak}${disg}`;
    if (u.chantOn) return 'Chanting';
    if (u.hold) return `Standing ground${disg}`;
    if (u.walking) return `Back to its place${disg}`;
    if (u.drill === DRILL_SIT) return `Resting${disg}`;
    if (u.drill === DRILL_PRACTICE) return `Practising${disg}`;
    return `Ready${disg}`;
  }
  if (u.order === ORDER_BUILD) {
    if (u.job === JOB_LEVEL) return site === 'the Shade lodge' ? 'Digging the Shade lodge pit' : site === 'a Hut' ? 'Levelling a Hut plot' : `Levelling the plot for ${site}`;
    // Step 12b: builders, and carriers fetching or chopping wood for a site (also repairs).
    if (u.job === JOB_WORK) return `${repair ? 'Repairing' : 'Building'} ${site}`;
    if (u.job === JOB_FETCH || u.job === JOB_GROUND) return `Fetching wood for ${site}`;
    if (u.job === JOB_PILE) return 'Taking a log to the Storehouse';
    if (u.job === JOB_BRING) return `Carrying wood to ${site}`;
    if (u.job === JOB_WAIT) return repair ? `Waiting for wood to repair ${site}` : `Waiting for wood for ${site}`;
    if (u.forSite && (u.job === JOB_TREE || u.job === JOB_CUT)) return `Chopping for ${site}`;
    if (u.job === JOB_TREE || u.job === JOB_CUT) return 'Clearing a tree off a plot';
    return 'Going to build';
  }
  if (u.order === ORDER_TRADE) return u.wayWet ? 'Trader · crossing the water' : u.wayStop ? 'Trader · at the market' : 'Trader · on the trade route';
  if (u.order === ORDER_GATHER) return u.log ? 'Taking wood to a Storehouse' : 'Fetching wood off the ground';
  if (u.order === ORDER_HAUL) return 'Taking wood back to the Storehouse';
  if (u.order === ORDER_CHOP) return u.log ? 'Carrying a log' : 'Chopping wood';
  if (u.order === ORDER_MOVE) return 'Walking';
  if (u.order === ORDER_TASK) return 'Going home';
  if (u.order === ORDER_WANDER) {
    if (staff) return 'Working at the Storehouse';
    if (u.moveIn) return 'Moving into a Hut';
    if (u.eve === EVE_HOME || u.eve === EVE_INSIDE) return 'Home for the night';
    if (u.eve === EVE_SEAT || u.eve === EVE_DANCE) return 'At the fire';
    if (u.eve !== EVE_NONE) return 'Evening';
    return u.homeId ? 'Idle' : 'Idle · no home yet';
  }
  if (u.order === ORDER_NONE) return 'Idle';
  return '';
}

/**
 * Step 9b: building with the Kin. The build bar's Hut (or B, B) places plots: a ghost follows the cursor (R / Shift+R
 * / the wheel turn it), green or red with the reason, click places (Shift places more), right-click or Esc stops.
 * The selected Kin build it; none selected, the 3 nearest idle Kin go. A click on a Hut selects it (its ring and what floats over it);
 * Delete cancels a plot or unfinished Hut; right-click a site with Kin selected = help build. Esc with nothing
 * selected opens the settings.
 */
export class BuildInput {
  placing = false;
  /** Step 10a: what is being placed: HUT or a lodge type. */
  placeType = HUT;
  /** The Food Source that was clicked (its number, 0 none), and the one a Storehouse being placed would take. */
  source = 0;
  private beside = 0;
  /** The Food Sources the player has found (set by main). */
  knownSources: () => number[] = () => [];
  /** The Food Source a Storehouse would take now, 0 none. */
  get taking(): number {
    return this.placing && this.placeType === STOREHOUSE ? this.beside : 0;
  }
  /** The build bar is open without a selection (B). */
  barOpen = false;
  hutId = -1;
  /** Step 277 (Elliott): the Storehouse whose own tower was clicked: while it is the chosen building, the tower is what is chosen. */
  private towerOf = -1;
  private get onTower(): boolean {
    return this.hutId >= 0 && this.towerOf === this.hutId;
  }
  /** Step 133: another tribe's building clicked, to see what it is (-1 none). */
  foeId = -1;
  /** Step 133: whether the player has found a building (fog of war), and a few words about what else the mouse is on; main sets them. */
  known: (b: Building) => boolean = () => true;
  siteNote: (x: number, y: number) => string = () => '';
  private multi = 0;
  private wheelAt = 0;
  private frame = 0;
  private readonly tip = document.createElement('div');
  /** Step 194: what floats over the world now, for marks.ts; `extra`: more of it, `seen`: in sight now (main sets them). */
  wants: readonly MarkWant[] = [];
  extra: (() => MarkWant[]) | null = null;
  seen: (b: Building) => boolean = () => true;
  /** Step 254: a few more words for the plot's tip: the homes a Campfire here would light. */
  private tipMore(): string {
    const at = this.placeType === CAMPFIRE ? this.ghostAt() : null, n = at ? litFrom(this.world, PLAYER_VILLAGE, at).length : 0;
    return at ? ` · lights ${n || 'no'} ${n === 1 ? 'home' : 'homes'}` : '';
  }
  private shownYard = 0;
  private readonly _g = new THREE.Vector3();
  private readonly _n = new THREE.Vector3();
  /** 13a-fix: the building picker (the camera ray against each building's box). */
  private readonly ray = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly items = new Map<number, PickItem>();
  private itemsAt = -1;
  private itemList: PickItem[] = [];
  /** 13a-fix: the building under the cursor (this frame), the right-click order it takes, and its label. */
  hover: Building | null = null;
  /** Step 212: how far off the building found last is (m), and the canoe or balloon under the cursor (id, 0 none) with whether the selected people can climb in. */
  hitT = Infinity;
  /** Step 277: whether it was found by its own tower (a Storehouse's), and so for the one under the cursor. */
  private hitTower = false;
  private hoverTower = false;
  hoverVessel = 0;
  canBoard = false;
  /** Step 217: the ancient site that was clicked, and the one under the mouse: 'w' and a Watcher Head's id, 'hall', or ''. */
  site = '';
  hoverPlace = '';
  hoverOrder: '' | 'Be blessed' | 'Train' | 'Help build' | 'Pray' | 'Make a canoe' | 'Make a balloon' | 'Climb in' | 'Go inside' | 'Guard this home' | 'Rest here' | 'Keep watch' | 'Fetch' = '';
  private readonly tag = document.createElement('div');
  private hoverTree = -1;
  private hoverGrove: Grove | null = null;
  private hoverHeap: Heap | null = null;
  private hoverSite = '';
  /** Step 102: a Watch Tower's reach, drawn while one is placed, selected or under the mouse (set by main). */
  reach: SpellGhost | null = null;
  private reachKey = '';
  /** Step 219: the world as the player last saw it (set by main): what the mouse finds and the marks tell of. */
  asSeen: World;

  constructor(
    private readonly world: World,
    private readonly kin: KinView,
    private readonly cam: GameCamera,
    private readonly orders: OrderInput,
    private readonly ghost: PlacementGhost,
    private readonly ring: PlacementGhost,
    private readonly hoverRing: PlacementGhost,
    canvas: HTMLElement,
    private readonly settings: { open: boolean; show(on: boolean): void },
  ) {
    this.asSeen = world;
    this.tip.className = 'plot-tip';
    this.tip.style.display = 'none';
    document.body.appendChild(this.tip);
    this.tag.className = 'order-tag';
    this.tag.style.display = 'none';
    document.body.appendChild(this.tag);
    budget.register('building-pick', 0.1);
    cam.wheelTaken = (e) => {
      if (!this.placing) return false;
      const now = performance.now();
      if (now - this.wheelAt > 110 && Math.abs(e.deltaY) > 0.5) {
        this.wheelAt = now;
        this.turn(e.deltaY > 0 ? 1 : -1);
      }
      return true;
    };
    const down = { x: 0, y: 0 };
    canvas.addEventListener('pointerdown', (e) => {
      down.x = e.clientX;
      down.y = e.clientY;
    });
    canvas.addEventListener('pointerup', (e) => {
      if (!this.placing || this.orders.debug) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
      if (e.button === 2) this.stop();
      else if (e.button === 0) this.place(e.shiftKey);
    });
    // Keys first (capture): the build keys win over the orders' and the debug keys.
    window.addEventListener('keydown', (e) => this.onKey(e), { capture: true });
    window.addEventListener('keyup', (e) => {
      // Shift let go after placing several: stop placing.
      if (e.key === 'Shift' && this.placing && this.multi > 0) this.stop();
    });
  }

  /** The build bar's Hut button (and B with the bar open); step 10a: a lodge's button (its type). */
  startHut(type = HUT): void {
    this.placing = true;
    this.source = this.beside = 0;
    this.placeType = type;
    this.ghost.type = type;
    this.multi = 0;
    this.hutId = -1;
    this.orders.mode = null;
  }

  stop(): void {
    this.placing = false;
    this.beside = 0;
    this.multi = 0;
    this.ghost.update(this.world, null);
    this.tip.style.display = 'none';
  }

  turn(d: number): void {
    this.ghost.facing = (this.ghost.facing + d + 8) % 8;
  }

  private check = (face: number, i: number, j: number, facing: number): PlaceResult => this.world.units.canPlaceHut(PLAYER_VILLAGE, face, i, j, facing, this.placeType);

  /** Puts the ghost where the mouse is; a Storehouse on the free Food Source nearest to it, as that lies. */
  private aim(at: THREE.Vector3 | null): void {
    const U = this.world.units;
    if (at && this.placeType === STOREHOUSE && U.food.on) {
      const k = SPHERE_UNITS / at.length();
      this.beside = nearestFree(this.world, this.knownSources(), [at.x * k, at.y * k, at.z * k], unitsFromCm(SOURCE_NEAR_M * 100) ** 2);
      const g = U.food.grove(this.beside);
      if (g) return this.ghost.put({ face: g.face, i: g.i, j: g.j, facing: g.facing, result: U.sourceFree(PLAYER_VILLAGE, g.id) });
    }
    this.ghost.update(this.world, at, this.check);
  }

  /** Step 254: where the ghost stands (sphere position), or null. */
  private ghostAt(): readonly number[] | null {
    const g = this.ghost.last, G = this.world.units.graph;
    if (!g) return null;
    const k = G.at(g.face, g.i, g.j) * 3;
    return [G.pos[k], G.pos[k + 1], G.pos[k + 2]];
  }

  private place(shift: boolean): void {
    const g = this.ghost.last;
    if (!g || g.result !== 'ok') return void (g && this.orders.refused?.());
    // Step 102: the selected Kin build every plot placed with Shift, one after another (none selected: the nearest idle Kin).
    const ids = this.orders.own();
    const queue = shift || this.multi > 0;
    this.world.issue({ kind: 'placeHut', village: PLAYER_VILLAGE, face: g.face, i: g.i, j: g.j, facing: g.facing, ids, type: this.placeType, queue, source: this.taking || undefined });
    this.multi++;
    if (!shift) this.stop();
  }

  /** Step 277: the box of a Storehouse's own tower. */
  private storeBox(b: Building): PickBox | undefined {
    const F = this.world.units.food;
    return b.type === STOREHOUSE ? towerBox(F.grove(F.sourceOf(b.id))?.kind === FISHING, lodgeScale(b, R)[0]) : undefined;
  }

  /**
   * 13a-fix: the building under a screen point: the first whose box (fitted to its drawn size, roof included) the
   * camera ray enters, any building of any tribe, or null. Measured as 'building-pick'.
   */
  buildingAt(x: number, y: number): Building | null {
    const t0 = performance.now();
    const list = this.asSeen.buildings.list;
    // A building never moves: its box's frame and ground height are worked out once (new ones added, gone ones
    // dropped when the list changes); the build progress is read each time.
    if (this.itemsAt !== this.asSeen.buildings.version) {
      this.itemsAt = this.asSeen.buildings.version;
      const live = new Set<number>();
      for (const b of list) {
        live.add(b.id);
        if (this.items.get(b.id)?.type === b.type) continue;
        const { dir, fwd } = hutFrame(b);
        this.items.set(b.id, { id: b.id, type: b.type, up: dir, fwd, base: groundHeight(this._g.set(dir[0], dir[1], dir[2])), progress: b.progress, tower: this.storeBox(b) });
      }
      for (const id of this.items.keys()) if (!live.has(id)) this.items.delete(id);
      this.itemList = [...this.items.values()];
    }
    for (const b of list) {
      const it = this.items.get(b.id);
      if (it) it.progress = b.progress;
    }
    this.ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.cam.camera);
    const o = this.ray.ray.origin, d = this.ray.ray.direction;
    const hit = pickBuilding([o.x, o.y, o.z], [d.x, d.y, d.z], this.itemList, R);
    budget.report('building-pick', performance.now() - t0);
    this.hitT = hit ? hit.t : Infinity;
    this.hitTower = !!hit?.tower;
    return hit ? list.find((b) => b.id === hit.id) ?? null : null;
  }

  /**
   * The player's Hut or lodge (or plot) under a screen point, or null. 13a-fix: the building the camera ray meets first
   * (buildingAt; another building in front of yours hides it); with none, the one whose plot the ground point is on
   * (measured at the ground's height: before, the building's middle was taken at sea level, so in a village 10 m above
   * the sea nothing was ever within reach).
   */
  hutAt(x: number, y: number): Building | null {
    const mine = (b: Building) => isKinMade(b) && this.world.units.villageOfSite(b) === PLAYER_VILLAGE;
    const hit = this.buildingAt(x, y);
    if (hit) return mine(hit) ? hit : null;
    const p = this.cam.screenToGround(x, y, this._g);
    if (!p) return null;
    const r = p.length();
    let best: Building | null = null, bd = Infinity;
    for (const b of this.world.buildings.list) {
      if (!mine(b)) continue;
      const { dir } = hutFrame(b);
      const d = (dir[0] * r - p.x) ** 2 + (dir[1] * r - p.y) ** 2 + (dir[2] * r - p.z) ** 2;
      if (d < bd && d < (isLodge(b.type) && b.type !== LODGE_SHADE ? 6 * 6 : 3.5 * 3.5)) {
        bd = d;
        best = b;
      }
    }
    return best;
  }

  /** 13a-fix: your Spirit Circle under a screen point (the picker; the ground near it when no building is hit). */
  circleAt(x: number, y: number): boolean | null {
    const hit = this.buildingAt(x, y);
    if (!hit) return null;
    return hit.type === CIRCLE && this.world.units.villageOfSite(hit) === PLAYER_VILLAGE;
  }

  /** Step 208: your finished Campfire under a screen point (its id: right-click it to send people there), or 0. */
  fireAt(x: number, y: number): number {
    const b = this.buildingAt(x, y);
    return b && b.type === CAMPFIRE && b.progress >= PROGRESS_FULL && this.world.units.villageOfSite(b) === PLAYER_VILLAGE ? b.id : 0;
  }

  /** A site the player's Kin can build under a screen point (for right-click = help build), or -1. */
  siteAt = (x: number, y: number): number => {
    const b = this.hutAt(x, y);
    return b && this.world.units.siteOpen(b) ? b.id : -1;
  };

  /** A left click that picked no Kin: select the Hut under it (or nothing). */
  clickEmpty(x: number, y: number): void {
    const b = this.hutAt(x, y);
    this.hutId = b ? b.id : -1;
    this.towerOf = b && this.hitTower ? b.id : -1;
    this.foeId = b ? -1 : (this.foeAt(x, y)?.id ?? -1);
    this.site = b || this.foeId >= 0 ? '' : this.placeAt(x, y);
    // Step 254 (Elliott): a Food source; one that has a building of yours stands for that building.
    this.source = b || this.foeId >= 0 || this.site ? 0 : this.sourceUnder(x, y);
    const by = this.source ? this.world.units.holder(this.source) : undefined;
    if (by && this.world.units.villageOfSite(by) === PLAYER_VILLAGE) {
      this.source = 0;
      this.hutId = by.id;
    }
  }

  /** Step 254: the found Food source under a screen point, or 0. */
  private sourceUnder(x: number, y: number): number {
    return this.orders.groveAt(x, y)?.id ?? 0;
  }

  /** Step 212: no building is chosen (a canoe or balloon was clicked). */
  unpick(): void {
    this.site = '';
    this.source = 0;
    this.hutId = this.foeId = -1;
  }

  /** Step 217: the ancient site under a screen point that the player has found, with no building in front of it. */
  placeAt(x: number, y: number): string {
    const k = this.orders.hooks.headAt(x, y);
    return k >= 0 ? `w${k}` : this.orders.hooks.hallAt(x, y) ? 'hall' : '';
  }

  /** Step 133: another tribe's standing building under a screen point, once the player has found it, or null. */
  foeAt(x: number, y: number): Building | null {
    const b = this.buildingAt(x, y);
    return b && b.state !== DESTROYED && this.world.units.villageOfSite(b) !== PLAYER_VILLAGE && this.known(b) ? b : null;
  }

  /** Step 10b: the selected finished lodge (null if none). */
  lodge(): Building | null {
    const b = this.hutId >= 0 ? this.world.units.building(this.hutId) : undefined;
    return b && isLodge(b.type) && this.world.units.lodgeReady(b) ? b : null;
  }

  /**
   * Step 10b: the selected lodge's Train button (T): the nearest idle Kin goes to its line (refused when full). 13a-fix:
   * with none idle, the nearest working Kin (its job ends); "No Kin to train" only when the village has none left
   * (every Kin already in a line, or none at all).
   */
  train(count = 1): void {
    const b = this.lodge();
    if (!b) return;
    const n = this.world.units.queueOf(b.id)?.ids.length ?? 0;
    const most = queueMaxOf(b.type - LODGE_SHIELD);
    if (n >= most) {
      this.orders.say(`The ${LODGES[b.type - LODGE_SHIELD].name}'s line is full (${most})`);
      return;
    }
    const v = this.world.units.villageOfSite(b);
    const any = this.world.units.list.some((u) => u.village === v && u.type === KIN && !isWarrior(u) && u.state === ALIVE && u.order !== ORDER_TRAIN);
    if (!any) {
      this.orders.say('No Kin to train');
      return;
    }
    this.world.issue({ kind: 'trainCall', lodge: b.id, count });
  }

  /** Step 189: the selected finished Dock or Balloon Hut (null if none). */
  yard(): Building | null {
    const b = this.hutId >= 0 ? this.world.units.building(this.hutId) : undefined;
    return b && this.world.units.yardReady(b) && this.world.units.villageOfSite(b) === PLAYER_VILLAGE ? b : null;
  }

  /** Step 189: the Build ring (T, Shift + T three): the yard calls the nearest idle Kin. */
  private makeVessels(count: number): void {
    const b = this.yard();
    if (!b) return;
    const U = this.world.units;
    const y = yardInfo(this.world, b, '');
    if (y.room <= 0) this.orders.say(y.full);
    else if (!U.list.some((u) => u.village === PLAYER_VILLAGE && u.type === KIN && !isWarrior(u) && u.state === ALIVE && !u.craft && u.order !== ORDER_TRAIN)) this.orders.say('No Kin to make one');
    else this.world.issue({ kind: 'yardCall', building: b.id, count });
  }

  /** Step 189: one being made is called off (0: the last begun). */
  private callOff(id: number): void {
    const b = this.yard();
    if (b) this.world.issue({ kind: 'yardCancel', building: b.id, id });
  }

  /** Step 189: flies to the empty vehicles ready to climb into, one after another. */
  private showReady(): void {
    const b = this.yard();
    if (!b) return;
    const all = readyVessels(this.world, b);
    if (!all.length) return;
    const v = all[(all.findIndex((x) => x.id === this.shownYard) + 1) % all.length];
    this.shownYard = v.id;
    this.cam.rig.flyTo(new THREE.Vector3(v.p[0], v.p[1], v.p[2]).normalize());
  }

  /** Step 102: the selected lodge goes on training by itself, or stops doing so (Y). */
  repeat(): void {
    const b = this.lodge();
    if (b) this.world.issue({ kind: 'repeatTrain', lodge: b.id, on: !this.world.units.queueOf(b.id)?.repeat });
  }

  /** Step 135: the selected lodge takes mana for its training, or stops doing so (N). */
  lodgeMana(): void {
    const b = this.lodge();
    if (b) this.world.issue({ kind: 'lodgeMana', lodge: b.id, on: !!this.world.units.queueOf(b.id)?.off });
  }

  /** Step 10b: a queued Kin's portrait clicked (or the Kin right-clicked): it leaves the line. */
  cancelQueued(id: number): void {
    const b = this.lodge();
    if (b) this.world.issue({ kind: 'cancelTrain', lodge: b.id, id });
  }

  /** Step 148: the selected Storehouse of the player's, finished, or 0. */
  store(): number {
    const b = this.world.buildings.byId(this.hutId);
    return b && b.type === STOREHOUSE && b.state !== DESTROYED && b.progress >= PROGRESS_FULL && this.world.units.villageOfSite(b) === PLAYER_VILLAGE ? b.id : 0;
  }

  /**
   * Step 10b: a right-click with a finished lodge selected: on one of its queued Kin, that Kin leaves the line; on the
   * ground, the lodge's rally point. Returns false when there is no lodge selected.
   */
  lodgeRight(x: number, y: number, pts: readonly { id: number; x: number; y: number }[]): boolean {
    const b = this.lodge();
    if (!b) return false;
    const q = this.world.units.queueOf(b.id);
    if (q) {
      let best = -1, bd = 24 * 24;
      for (const p of pts) {
        if (!q.ids.includes(p.id)) continue;
        const d = (p.x - x) ** 2 + (p.y - y) ** 2;
        if (d < bd) {
          bd = d;
          best = p.id;
        }
      }
      if (best >= 0) {
        this.cancelQueued(best);
        return true;
      }
    }
    const g = this.cam.screenToGround(x, y, this._g);
    if (!g) return true;
    const d = g.clone().normalize().multiplyScalar(SPHERE_UNITS);
    this.world.issue({ kind: 'rally', lodge: b.id, target: [Math.round(d.x), Math.round(d.y), Math.round(d.z)] });
    this.kin.markTarget(g);
    return true;
  }

  /** Step 14d: the player's finished Watch Tower (step 277: or a Storehouse's own tower) under a screen point (warriors right-click it to man it), or null. */
  towerAt(x: number, y: number): Building | null {
    const b = this.hutAt(x, y);
    return b && this.world.units.towerReady(b) && (b.type === TOWER || this.hitTower) && this.world.units.villageOfSite(b) === PLAYER_VILLAGE ? b : null;
  }

  /** Step 16a: the player's finished Dock or Balloon Hut under a screen point (Kin right-click it to make a vessel), or null. */
  yardAt(x: number, y: number): Building | null {
    const b = this.hutAt(x, y);
    return b && this.world.units.yardReady(b) && this.world.units.villageOfSite(b) === PLAYER_VILLAGE ? b : null;
  }

  /** Step 10b: the player's finished lodge under a screen point (selected Kin right-click it to train), or null. */
  lodgeAt(x: number, y: number): Building | null {
    const b = this.hutAt(x, y);
    return b && isLodge(b.type) && this.world.units.lodgeReady(b) ? b : null;
  }

  /** Step 130: your finished Hut right under a screen point (selected people right-click it to go inside), or null. */
  homeAt(x: number, y: number): Building | null {
    const b = this.buildingAt(x, y);
    return b && this.world.units.villageOfSite(b) === PLAYER_VILLAGE && b.type === HUT && this.world.units.capOf(b) > 0 && b.fire === 0 && !this.world.units.siteOpen(b) ? b : null;
  }

  /** The selected Hut's button: everyone sent inside comes out. */
  private allOut(): void {
    const b = this.hutId >= 0 ? this.world.units.building(this.hutId) : undefined;
    if (b?.type === HUT) this.world.issue({ kind: 'leaveHut', hut: b.id });
  }

  /** Step 196: a figure on a home pressed: to that person (chosen, when it is yours). */
  private toPerson(id: number): void {
    const u = this.world.units.byId(id);
    if (u) this.flyToPerson(u);
  }
  flyToPerson: (u: Unit) => void = () => undefined;

  private cancel(): void {
    const b = this.hutId >= 0 ? this.world.units.building(this.hutId) : undefined;
    if (b && isLodge(b.type) && this.world.units.lodgeReady(b)) {
      // Step 10b: Delete on a finished lodge: the last in its line goes back to village life.
      if (this.world.units.queueOf(b.id)?.ids.length) this.world.issue({ kind: 'cancelTrain', lodge: b.id });
      return;
    }
    if (this.yard()) return this.callOff(0);
    if (b && this.world.units.siteOpen(b)) {
      this.world.issue({ kind: 'cancelSite', id: b.id });
      if (b.fromSize < 0) this.hutId = -1;
    }
  }

  private onKey(e: KeyboardEvent): void {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    if (this.orders.debug) return;
    const take = (): void => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    if (e.code === 'Escape') {
      if (this.closeMap()) take();
      else if (this.placing) {
        this.stop();
        take();
      } else if (this.settings.open) {
        this.settings.show(false);
        take();
      } else if (this.hutId >= 0) {
        this.hutId = -1;
        take();
      } else if (this.foeId >= 0) {
        this.foeId = -1;
        take();
      } else if (this.source) {
        this.source = 0;
        take();
      } else if (this.barOpen && !this.kin.selected.size) {
        this.barOpen = false;
        take();
      } else if (!this.kin.selected.size && !this.orders.mode) {
        this.settings.show(true);
        take();
      }
      return;
    }
    if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
    // Step 11a: with only Shades selected, B is their Set fire.
    if (e.code === 'KeyB' && this.orders.shadeOnly()) return;
    if (e.code === 'KeyB') {
      take();
      if (this.placing) {
        this.stop();
        this.barOpen = false;
      } else if (this.barOpen || this.kin.selected.size) this.startHut();
      else this.barOpen = true;
      return;
    }
    if (this.placing && e.code === 'KeyR') {
      take();
      this.turn(e.shiftKey ? -1 : 1);
      return;
    }
    if ((e.code === 'Delete' || e.code === 'Backspace') && this.hutId >= 0) {
      take();
      this.cancel();
    }
    // Step 10b: T with a finished lodge selected: train (the nearest idle Kin goes).
    if (e.code === 'KeyT' && this.lodge()) {
      take();
      this.train(e.shiftKey ? 5 : 1);
    }
    if (e.code === 'KeyT' && this.yard()) {
      take();
      this.makeVessels(e.shiftKey ? 3 : 1);
    }
    if (e.code === 'KeyY' && this.lodge()) {
      take();
      this.repeat();
    }
    if (e.code === 'KeyN' && this.lodge()) {
      take();
      this.lodgeMana();
    }
  }

  /** Step 182: Esc puts the big map away first (true when it was open). */
  closeMap: () => boolean = () => false;

  /** Step 182: what lies under the cursor, for the line round it: goods, a Food Source or a tree. */
  get hoverThing(): { heap: Heap | null; grove: Grove | null; tree: number } {
    return { heap: this.hoverHeap, grove: this.hoverGrove, tree: this.hoverTree };
  }

  /** Per frame: the ghost and its tooltip, the selected Hut's ring, and what floats over the world. */
  update(pointer: { x: number; y: number }): void {
    if (this.kin.selected.size || this.placing) this.foeId = -1;
    if (this.kin.selected.size) this.hutId = -1;
    if (this.hutId >= 0) this.foeId = -1;
    if (this.kin.selected.size || this.placing || this.hutId >= 0 || this.foeId >= 0 || this.orders.vessel) {
      this.site = '';
      if (!this.placing) this.source = 0;
    }
    if (this.placing) {
      this.aim(pointer.x >= 0 ? this.cam.screenToGround(pointer.x, pointer.y) : null);
      const g = this.ghost.last;
      if (g) {
        const ok = g.result === 'ok';
        const own = this.orders.own().length;
        const t = this.placeType;
        const name = isLodge(t) ? LODGES[t - LODGE_SHIELD].name : t === TOWER ? 'Watch Tower' : t === DOCK ? 'Dock' : t === BALLOON_HUT ? 'Balloon Hut' : t === CAMPFIRE ? 'Campfire' : t === CIRCLE ? 'Spirit Circle' : t === STOREHOUSE ? 'Storehouse' : 'Hut';
        const most = maxBuildersOf(t, 0);
        const where = g.snapped ? ' · moved to the nearest spot that fits' : '';
        const slope = ok && this.world.units.slopeAt(g.face, g.i, g.j, g.facing, t) ? ' · the Kin flatten the slope first' : '';
        const why = t === DOCK && !ok ? ' · no Dock spot near: look along the coast' : '';
        const text = ok ? `${name} · ${woodNeedOf(t, 0)} wood · ${own ? `${Math.min(own, most)} selected Kin build it` : 'the 3 nearest idle Kin build it'}${slope}${this.tipMore()}${where}` : REASONS[g.result as Exclude<PlaceResult, 'ok'>] + why;
        const say = named(text);
        if (this.tip.textContent !== say) this.tip.textContent = say;
        this.tip.classList.toggle('ok', ok);
        this.tip.style.display = '';
        this.tip.style.left = `${pointer.x}px`;
        this.tip.style.top = `${pointer.y}px`;
      } else this.tip.style.display = 'none';
    }
    const b = this.hutId >= 0 ? this.world.units.building(this.hutId) : undefined;
    if (!b) {
      this.hutId = -1;
      const foe = this.foeId >= 0 ? this.asSeen.buildings.byId(this.foeId) : undefined;
      if (foe && foe.state !== DESTROYED) this.ring.showBuilding(foe, [1, 0.35, 0.25]);
      else {
        this.foeId = -1;
        this.ring.hide();
      }
    } else this.ring.showBuilding(b, [1, 0.82, 0.45], this.onTower ? this.storeBox(b) : undefined); // step 50: square to the building (diagonal Huts too)
    this.hoverUpdate(pointer);
    this.look(pointer);
    this.mark();
    this.towerReach(b ?? null);
    this.frame++;
  }

  /**
   * 13a-fix: the building under the cursor: a faint ring round your own (not the selected one), and with your Kin
   * selected the order a right-click gives there, as a label by the cursor: Train (your finished lodge), Help build
   * (your unfinished plot or building), Pray (your Spirit Circle). The cursor itself is the orders' (OrderInput.update).
   */
  private hoverUpdate(pointer: { x: number; y: number }): void {
    const U = this.world.units, on = pointer.x >= 0 && !this.placing && !this.settings.open;
    // Step 212: a canoe or balloon in front of whatever else is there.
    const v = on ? U.vessels.byId(this.orders.hooks.vesselAt(pointer.x, pointer.y)) : undefined;
    this.hoverVessel = v && v.gone < 0 ? v.id : 0;
    this.canBoard = false;
    const b = on && !this.hoverVessel ? this.buildingAt(pointer.x, pointer.y) : null;
    this.hoverTower = !!b && this.hitTower;
    this.hoverPlace = on && !this.hoverVessel && !b ? this.placeAt(pointer.x, pointer.y) : '';
    const mine = !!b && U.villageOfSite(b) === PLAYER_VILLAGE;
    const kinSel = this.orders.own().some((id) => {
      const u = U.byId(id);
      return !!u && u.type === KIN && !isWarrior(u);
    });
    let order: BuildInput['hoverOrder'] = '';
    if (b && mine && kinSel) {
      if (isLodge(b.type) && U.lodgeReady(b)) order = 'Train';
      else if (isKinMade(b) && U.siteOpen(b)) order = 'Help build';
      else if (b.type === CIRCLE) order = 'Pray';
      else if (isYard(b.type) && b.progress >= PROGRESS_FULL) order = b.type === DOCK ? 'Make a canoe' : 'Make a balloon';
    }
    // Step 130: Kin and warriors go inside a finished Hut (while it has beds).
    // Step 205: warriors guard it (they go before Kin).
    if (!order && b && mine && this.orders.own().length && this.homeAt(pointer.x, pointer.y)) {
      if (this.orders.warriors().length && U.guards(b.id) < U.capOf(b)) order = 'Guard this home';
      else if (kinSel && U.staying(b.id) < U.capOf(b)) order = 'Go inside';
    }
    // (Elliott: units but Kin rest at a Campfire.)
    if (!order && b && mine && b.type === CAMPFIRE && b.progress >= PROGRESS_FULL && this.orders.warriors().length) order = 'Rest here';
    // Step 277: your Spiritcaller goes up a tower, or a warrior up an empty one (else they guard its foot).
    if (!order && b && mine && U.towerReady(b) && (b.type === TOWER || this.hoverTower) && this.orders.movers().some((id) => { const u = U.byId(id); return !!u && (u.type === CALLER || (isWarrior(u) && !U.towerFolk(b.id).length)); })) order = 'Keep watch';
    // Step 217: anyone prays at a Watcher Head; your Spiritcaller at the Hall.
    if (this.hoverPlace) order = this.orders.siteOrder(this.hoverPlace);
    if (!order && !b && kinSel && pointer.x >= 0 && !this.placing && !this.settings.open && this.orders.heapAt(pointer.x, pointer.y)) order = 'Fetch';
    // Step 189: a canoe or balloon your selected people can climb into, with its free seats.
    let label: string = order;
    if (order === 'Make a canoe' || order === 'Make a balloon') label = b && U.yardRoom(b) > 0 ? `${order} · ${VESSEL.wood[b.type === DOCK ? 0 : 1]} wood` : `No room to make more now`;
    if (v && this.hoverVessel) {
      order = '';
      // (Step 212: the Spiritcaller too.)
      const can = this.orders.movers().some((id) => !U.byId(id)?.vessel) ? boarding(U.vessels, v, PLAYER_VILLAGE) : 'away';
      if (can === 'climb' || can === 'take') {
        const free = v.seats.filter((s) => !s).length;
        this.canBoard = true;
        order = 'Climb in';
        label = can === 'climb' ? `Climb in · ${free} of ${v.seats.length} seats free` : `Take it · ${free} seats`;
      }
    }
    this.hover = b;
    this.hoverOrder = order;
    // Step 22: the building itself is outlined now (main.ts, hover outline); the ground rectangle is no longer shown.
    this.hoverRing.hide();
    if (order) {
      const say = named(label);
      if (this.tag.textContent !== say) this.tag.textContent = say;
      this.tag.style.left = `${pointer.x}px`;
      this.tag.style.top = `${pointer.y}px`;
      this.tag.style.display = '';
    } else this.tag.style.display = 'none';
  }

  /** What can be gathered under the mouse (looked for ten times a second, when no building is under it). */
  private look(pointer: { x: number; y: number }): void {
    const quiet = pointer.x < 0 || this.placing || this.settings.open || this.orders.debug || !!this.orders.mode || !!this.hover || !!this.hoverVessel || !!this.hoverPlace;
    if (quiet) {
      this.hoverHeap = this.hoverGrove = null;
      this.hoverTree = -1;
      this.hoverSite = '';
      return;
    }
    if (this.frame % 6 !== 1) return;
    const { x, y } = pointer;
    this.hoverHeap = this.orders.heapAt(x, y);
    this.hoverGrove = this.hoverHeap ? null : this.orders.groveAt(x, y);
    this.hoverTree = this.hoverHeap || this.hoverGrove ? -1 : this.orders.treeAt(x, y);
    this.hoverSite = this.siteNote(x, y);
  }

  /** Step 194: what floats over the world now (marks.ts): the building that was clicked, then what the mouse rests on. */
  private mark(): void {
    const w = this.world, U = w.units, v = PLAYER_VILLAGE, dye = TRIBE_DYES[v % 4];
    const next: MarkWant[] = [];
    const add = (key: string, at: THREE.Vector3, up: number, r: number, pinned: boolean, spec: () => MarkSpec): void => {
      if (next.some((m) => m.key === key)) return;
      const had = this.wants.find((m) => m.key === key);
      const base = at.clone().normalize();
      base.multiplyScalar(R + Math.max(0, groundHeight(base)));
      // (The words are worked out ten times a second; where they stand, every frame.)
      next.push({ key, spec: had && had.pinned === pinned && this.frame % 6 ? had.spec : spec(), base, top: base.clone().addScaledVector(this._n.copy(base).normalize(), up), r, pinned });
    };
    const building = (b: Building, pinned: boolean, tower: boolean): void => {
      if (b.state === DESTROYED) return;
      const own = U.villageOfSite(b) === v;
      if (!own && !this.known(b)) return;
      const top = tower && own && U.towerReady(b) ? this.storeBox(b) : undefined;
      if (top) {
        const c = U.platform(b).c;
        return add(`l${b.id}`, this._g.set(c[0], c[1], c[2]), top.y1 + 0.3, top.hx + 0.6, pinned, () => storeTowerMark(w, b));
      }
      const d = hutFrame(b).dir, box = PICK_BOXES[b.type];
      add(`b${b.id}`, this._g.set(d[0], d[1], d[2]), box ? boxTop(box, b.progress) + 0.3 : 5, box ? Math.max(box.hx, box.hz) + 0.6 : 4, pinned, () => (own ? buildingMark(w, b, dye, this.trade) : foreignMark(w, b, this.seen(b), pinned, this.orders.shadeOnly())));
    };
    if (!this.placing && !this.orders.debug) {
      const id = this.hutId >= 0 ? this.hutId : this.foeId, picked = id >= 0 ? this.asSeen.buildings.byId(id) : undefined;
      if (picked) building(picked, true, this.onTower);
      const p = (q: readonly number[]): THREE.Vector3 => this._g.set(q[0], q[1], q[2]);
      const heap = this.hoverHeap, grove = this.hoverGrove;
      // Step 212: the canoe or balloon that is chosen, and the one under the mouse.
      const vessel = (id: number, pinned: boolean): void => {
        const s = id ? U.vessels.byId(id) : undefined;
        if (!s || s.gone >= 0) return;
        const at = p(s.p), g = Math.max(0, groundHeight(this._n.copy(at).normalize())), fly = s.kind === BALLOON;
        add(`v${s.id}`, at, (fly ? Math.max(0, s.altCm / 100 - g) + 12.6 : 4.2), fly ? 2.2 : 3.6, pinned, () => vesselMark(w, s, v, this.orders.movers().length > 0));
      };
      vessel(this.orders.vessel, true);
      // Step 217: the ancient sites, as buildings: clicked, or under the mouse.
      const site = (s: string, pinned: boolean): void => {
        const h = s === 'hall' ? null : U.heads.list[Number(s.slice(1))], H = U.hall, seen = this.orders.hooks.seen, spring = U.springs.list[Number(s.slice(1)) - SPRING_ID];
        if (spring) return add(s, p(spring.p), 5.2, 4.4, pinned, () => springMark(w, v, spring, seen(spring.point)));
        if (h) add(s, p(h.p), 5.6, 3.9, pinned, () => headMark(w, v, h, seen(h.point)));
        else if (H && s === 'hall') add(s, p(H.p), 6.6, 7.4, pinned, () => hallMark(w, v, H, seen(H.point)));
      };
      // Step 254: a Food source, clicked or under the mouse.
      const source = (id: number, pinned: boolean): void => {
        const g = U.food.grove(id);
        if (g) add(`g${id}`, p(g.p), 4.4, 7, pinned, () => sourceMark(w, this.nameOf(g), id, pinned));
      };
      if (this.site) site(this.site, true);
      if (this.source) source(this.source, true);
      if (this.hoverVessel && !this.settings.open && !this.orders.mode) vessel(this.hoverVessel, false);
      else if (this.hover && !this.settings.open && !this.orders.mode) building(this.hover, false, this.hoverTower);
      else if (this.hoverPlace && !this.settings.open && !this.orders.mode) site(this.hoverPlace, false);
      else if (this.hoverSite && U.sky) {
        const [title, ...rest] = this.hoverSite.split(/: | · /);
        add('sky', p(U.sky.p), 7, 5, false, () => ({ title, foot: rest.join('. ') }));
      } else if (heap) add(`k${heap.id}`, p(heap.p), 1.6, 1.6, false, () => heapMark(w, heap));
      else if (grove) source(grove.id, false);
      else if (this.hoverTree >= 0) {
        const t = this.hoverTree;
        add(`t${t}`, this._g.set(w.trees.pos[t * 3], w.trees.pos[t * 3 + 1], w.trees.pos[t * 3 + 2]), this.asSeen.woods.state[t] === T_FALLEN ? 1.5 : 7, 1.6, false, () => treeMark(this.asSeen, t));
      }
      if (this.extra) next.push(...this.extra());
    }
    this.wants = next;
  }

  /** What a Food Source is called: berries by what grows there. */
  private nameOf(g: Grove): string {
    return g.kind === BERRIES ? GROVE_LOOKS[g.terrain]?.name ?? 'Berries' : sourceName(g.kind);
  }

  /** Step 254: the homes a Campfire being placed would light, and where it is (for the threads of light; main draws them). */
  fireThreads(): { from: readonly number[]; to: readonly number[]; food: boolean }[] {
    const at = this.placing && this.placeType === CAMPFIRE && this.ghost.last?.result === 'ok' ? this.ghostAt() : null;
    return at ? litFrom(this.world, PLAYER_VILLAGE, at).map((b) => ({ from: at, to: this.world.units.info(b).c, food: false })) : [];
  }

  /** Step 216: what the trade routes carry (set by main). */
  trade?: TradeWatch;


  /** Step 194: one of the gold rings under a clicked building pressed (markInfo.ts names them). */
  act(id: string): void {
    if (id === 'cancel') this.cancel();
    else if (id === 'settle') this.takeSource();
    else if (id === 'out') this.allOut();
    else if (id.startsWith('person')) this.toPerson(Number(id.slice(6)));
    else if (id === 'train' || id === 'train5') this.train(id === 'train' ? 1 : 5);
    else if (id === 'repeat') this.repeat();
    else if (id === 'mana') this.lodgeMana();
    else if (id.startsWith('head') || id === 'hall') this.orders.siteAct(this.site, id);
    else if (id === 'make' || id === 'make3') this.makeVessels(id === 'make' ? 1 : 3);
    else if (id === 'show') this.showReady();
    else if (id.startsWith('tower')) this.towerAct(id);
    else if (id === 'lookout') this.towerOf = this.hutId;
  }

  /** The choice over a Food Source pressed: a Storehouse goes up on it. */
  private takeSource(): void {
    const g = this.world.units.food.grove(this.source);
    if (!g) return;
    const fit = this.world.units.sourceFree(PLAYER_VILLAGE, g.id);
    if (fit !== 'ok') {
      this.orders.say(REASONS[fit]);
      return void this.orders.refused?.();
    }
    this.world.issue({ kind: 'placeHut', village: PLAYER_VILLAGE, face: g.face, i: g.i, j: g.j, facing: g.facing, ids: this.orders.own(), type: STOREHOUSE, source: g.id });
    this.source = 0;
  }

  /** Step 241 (Elliott): the selected Watch Tower calls the nearest of a kind, brings whoever is there down, or chooses the one up. */
  private towerAct(id: string): void {
    const U = this.world.units, b = this.hutId >= 0 ? U.building(this.hutId) : undefined;
    if (!b || !U.towerReady(b) || U.villageOfSite(b) !== PLAYER_VILLAGE) return;
    if (id === 'towerout') {
      this.world.issue({ kind: 'towerOut', tower: b.id });
      return;
    }
    const role = Number(id.slice(5)), up = U.towerFolk(b.id).find((u) => u.onTower);
    if (up && U.towerKind(up) === role) {
      this.kin.selected.clear();
      this.kin.selected.add(up.id);
    } else if (U.towerPick(b, role)) this.world.issue({ kind: 'towerCall', tower: b.id, role });
    else {
      this.orders.say(U.towerAble(b, role).length ? 'There is no way to this tower on foot for them' : 'Nobody is free to come');
      this.orders.refused?.();
    }
  }

  /** Step 102: rings on the ground for a Watch Tower: how far an Emberthrower on it throws (amber) and how far it sees (pale). */
  private towerReach(selected: Building | null): void {
    const g = this.reach;
    if (!g) return;
    const G = this.world.units.graph;
    let at: { face: number; i: number; j: number } | null = null;
    if (this.placing) {
      if (this.placeType === TOWER) at = this.ghost.last;
    } else {
      const b = selected ?? this.hover, store = selected ? this.onTower : this.hoverTower;
      if (b && (b.type === TOWER || (store && b.type === STOREHOUSE)) && b.state !== DESTROYED && this.world.units.villageOfSite(b) === PLAYER_VILLAGE) at = b;
    }
    const key = at ? `${at.face}:${at.i}:${at.j}:${this.world.terrain.version}` : '';
    if (key === this.reachKey) return;
    this.reachKey = key;
    if (!key) return g.hide();
    g.begin();
    if (at) {
      const store = this.placing ? null : selected ?? this.hover;
      const p = G.idOf[at.face][pointIndex(at.i, at.j)];
      const c = this._g.set(G.pos[p * 3], G.pos[p * 3 + 1], G.pos[p * 3 + 2]).normalize().multiplyScalar(R).clone();
      const throws = (COMBAT.fireRangeCm * LAND.perchRangePct) / 10000;
      // (From a Storehouse's tower the fire goes out from the tower; it is seen from as from its middle.)
      const q = store?.type === STOREHOUSE ? this.world.units.platform(store).c : null, f = q ? this._g.set(q[0], q[1], q[2]).normalize().multiplyScalar(R).clone() : c;
      g.ring(f, throws - 0.22, throws + 0.22, REACH_FIRE, 0.75, 0.75, 120);
      g.ring(f, throws - 3, throws - 0.22, REACH_FIRE, 0, 0.14, 120);
      g.ring(c, VISION.towerM - 0.18, VISION.towerM + 0.18, REACH_SIGHT, 0.5, 0.5, 160);
    }
    g.end();
  }

}
