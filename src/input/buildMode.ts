import * as THREE from 'three/webgpu';
import type { World } from '../sim';
import { ERRAND_MARK, ERRAND_STEAL, SCOUT } from '../sim/scouting';
import { STOREHOUSE, BALLOON_HUT, CAMPFIRE, CIRCLE, DESTROYED, DOCK, HEALTH_FULL, HUT, isKinMade, isLodge, isYard, LODGE_SHADE, LODGE_SHIELD, PROGRESS_FULL, STAGE_STARTS, TOWER, maxBuildersOf, woodNeedOf, type Building, type PlaceResult } from '../sim/buildings';
import { VESSEL } from '../sim/vessels';
import { BUILD, COMBAT, FOOD, HERD, WAR } from '../sim/economy';
import { Herds, type Herd } from '../sim/herds';
import { CARRY_FOOD, CARRY_WOOD, FED_HUNGRY, FED_WELL, HEAP_ID, HERD_ID, ROUTE_ID, type Grove, type Heap } from '../sim/food';
import { GROVE_LOOKS } from '../render/groveView';
import { LAND, Spells } from '../sim/spells';
import { VISION } from '../sim/vision';
import { T_FALLEN } from '../sim/wood';
import type { SpellGhost } from '../render/spellGhost';
import { queueMaxOf } from '../sim/lodgeLine';
import { groundHeight } from '../render/planet';
import { budget } from '../ui/budget';
import { pickBuilding, type PickItem } from './buildingPick';
import {
  EVE_FIRE, EVE_HOME, EVE_INSIDE, EVE_NONE, EVE_SEAT, EVE_DANCE, JOB_BRING, JOB_FETCH, JOB_GROUND, JOB_HUNT, JOB_PILE, JOB_LEVEL, JOB_TREE, JOB_CUT, JOB_WAIT, JOB_WORK,
  ORDER_BUILD, ORDER_CHOP, ORDER_GATHER, ORDER_HAUL, ORDER_MOVE, ORDER_NONE, ORDER_TASK, ORDER_WANDER, unitsFromCm, type Unit,
  ORDER_ATTACK, ORDER_AMOVE, ORDER_GUARD, ORDER_STAY, ORDER_TRAIN, KIN, ALIVE, DRILL_PRACTICE, DRILL_SIT, isWarrior, ROLE_SHADE,
} from '../sim/units';
import { kinLook, SKIN_TONES, HAIR_TONES } from '../render/kinLook';
import { pointIndex, SPHERE_UNITS } from '../sim/cube';
import type { GameCamera } from '../render/camera';
import { hutFrame, type PlacementGhost } from '../render/hutGame';
import type { KinView } from '../render/kin';
import { R } from '../render/terrainMath';
import { HutPanel, type HutInfo } from '../ui/hutPanel';
import { TRIBE_DYES } from '../render/buildings';
import { YardPanel } from '../ui/yardPanel';
import { readyVessels, yardInfo } from '../ui/yardInfo';
import { PLAYER_VILLAGE, type OrderInput } from './orders';

const REACH_FIRE = new THREE.Color(1.0, 0.55, 0.2);
const REACH_SIGHT = new THREE.Color(0.95, 0.92, 0.8);

/** What a plot that can't go somewhere says (the ghost's tooltip). */
const REASONS: Record<Exclude<PlaceResult, 'ok'>, string> = {
  circle: 'You already have a Spirit Circle (one at a time)',
  area: 'Outside the village area',
  edge: 'Too near the edge of the land',
  water: 'Water',
  steep: 'Too steep',
  level: 'Too steep (the ground falls away)',
  tree: 'A tree is in the way',
  boulder: 'A boulder is in the way',
  occupied: 'Overlapping another building',
  walkway: 'Keep a walkway clear round buildings',
  shore: 'The front half must reach the water',
  shallow: 'The pier end needs deeper water',
  cliff: 'The shore is too high above the water',
  facing: 'Turn the plot',
};

const SIZES = ['Small', 'Medium', 'Large'] as const;
const STAGES = ['footings', 'frame', 'walls', 'roof'] as const;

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
export function kinDoing(u: Unit, site = 'a Hut', repair = false): string {
  // Step 10b: training and warriors.
  if (u.order === ORDER_TRAIN) return u.inside ? `Training in ${site}` : `Waiting to train at ${site}`;
  if (u.order === ORDER_STAY) return u.inside ? 'Inside a Hut' : 'Going inside a Hut';
  // Step 11a: fights.
  if (u.listen) return 'Listening to a Truthsinger';
  if (u.fireB) return u.errand === ERRAND_STEAL ? (u.acting ? 'Stealing secrets · disguised' : 'Going to steal secrets · disguised') : u.errand === ERRAND_MARK ? 'Getting near enough to mark' : 'Setting a fire';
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
    if (u.job === JOB_PILE) return 'Taking a log to the woodpile';
    if (u.job === JOB_BRING) return `Carrying wood to ${site}`;
    if (u.job === JOB_WAIT) return repair ? `Waiting for wood to repair ${site}` : `Waiting for wood for ${site}`;
    if (u.forSite && (u.job === JOB_TREE || u.job === JOB_CUT)) return `Chopping for ${site}`;
    if (u.job === JOB_TREE || u.job === JOB_CUT) return 'Clearing a tree off a plot';
    return 'Going to build';
  }
  if (u.order === ORDER_GATHER && u.grove >= ROUTE_ID) return u.basket || u.log ? `Carrying ${u.basket ? 'food' : 'wood'} to another store` : 'Fetching goods to carry';
  if (u.order === ORDER_GATHER && u.grove >= HEAP_ID) return u.basket || u.log ? 'Taking goods to a Storehouse' : 'Fetching goods off the ground';
  if (u.order === ORDER_GATHER && u.grove > HERD_ID && !u.basket) return u.job === JOB_WAIT ? 'Waiting to hunt' : u.job === JOB_HUNT ? 'Hunting' : 'Fetching meat';
  if (u.order === ORDER_GATHER) return u.basket ? 'Carrying food to a Storehouse' : u.job === JOB_WAIT ? 'Waiting for fruit to ripen' : u.acting ? 'Gathering food' : 'Going to gather food';
  if (u.order === ORDER_HAUL) return 'Taking wood back to the woodpile';
  if (u.order === ORDER_CHOP) return u.log ? 'Carrying a log' : 'Chopping wood';
  if (u.order === ORDER_MOVE) return 'Walking';
  if (u.order === ORDER_TASK) return 'On an errand';
  if (u.order === ORDER_WANDER) {
    if (u.moveIn) return 'Moving into a Hut';
    if (u.eve === EVE_HOME || u.eve === EVE_INSIDE) return 'Home for the night';
    if (u.eve === EVE_FIRE || u.eve === EVE_SEAT || u.eve === EVE_DANCE) return 'At the fire';
    if (u.eve !== EVE_NONE) return 'Evening';
    return u.homeId ? 'Village life' : 'Village life · no home yet';
  }
  if (u.order === ORDER_NONE) return 'Idle';
  return '';
}

/**
 * Step 9b: building with the Kin. The build bar's Hut (or B, B) places plots: a ghost follows the cursor (R / Shift+R
 * / the wheel turn it), green or red with the reason, click places (Shift places more), right-click or Esc stops.
 * The selected Kin build it; none selected, the 3 nearest idle Kin go. A click on a Hut selects it (its ring and panel);
 * Delete cancels a plot or unfinished Hut; right-click a site with Kin selected = help build. Esc with nothing
 * selected opens the settings.
 */
export class BuildInput {
  placing = false;
  /** Step 10a: what is being placed: HUT or a lodge type. */
  placeType = HUT;
  /** The build bar is open without a selection (B). */
  barOpen = false;
  hutId = -1;
  /** Step 133: another tribe's building clicked, to see what it is (-1 none). */
  foeId = -1;
  /** Step 133: whether the player has found a building (fog of war), and a few words about what else the mouse is on; main sets them. */
  known: (b: Building) => boolean = () => true;
  siteNote: (x: number, y: number) => string = () => '';
  private multi = 0;
  private wheelAt = 0;
  private frame = 0;
  private readonly tip = document.createElement('div');
  readonly panel: HutPanel;
  /** Step 188: a finished Dock's or Balloon Hut's own panel, and the empty vehicle it last flew to. */
  readonly yardPanel: YardPanel;
  private shown = 0;
  private readonly _g = new THREE.Vector3();
  /** 13a-fix: the building picker (the camera ray against each building's box). */
  private readonly ray = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly items = new Map<number, PickItem>();
  private itemsAt = -1;
  private itemList: PickItem[] = [];
  /** 13a-fix: the building under the cursor (this frame), the right-click order it takes, and its label. */
  hover: Building | null = null;
  hoverOrder: '' | 'Train' | 'Help build' | 'Pray' | 'Make a canoe' | 'Make a balloon' | 'Climb in' | 'Go inside' | 'Gather food' | 'Hunt' | 'Fetch' | 'Send goods here' = '';
  private readonly tag = document.createElement('div');
  /** Step 102: a few words about the tree or the building of yours the mouse rests on. */
  private readonly note = document.createElement('div');
  private noteOn = '';
  private noteSince = 0;
  private hoverTree = -1;
  private hoverGrove: Grove | null = null;
  private hoverHeap: Heap | null = null;
  private hoverHerd: Herd | null = null;
  private hoverSite = '';
  /** Step 102: a Watch Tower's reach, drawn while one is placed, selected or under the mouse (set by main). */
  reach: SpellGhost | null = null;
  private reachKey = '';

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
    this.tip.className = 'plot-tip';
    this.tip.style.display = 'none';
    document.body.appendChild(this.tip);
    this.tag.className = 'order-tag';
    this.tag.style.display = 'none';
    document.body.appendChild(this.tag);
    this.note.className = 'order-tag hover-note';
    this.note.style.display = 'none';
    document.body.appendChild(this.note);
    budget.register('building-pick', 0.1);
    this.panel = new HutPanel(() => this.cancel(), (n) => this.train(n), (id) => this.cancelQueued(id), () => this.repeat(), (w) => this.hutOrder(w), () => this.lodgeMana(), (what) => this.routeOrder(what));
    this.yardPanel = new YardPanel((n) => this.makeVessels(n), (id) => this.callOff(id), () => this.showReady());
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
    this.placeType = type;
    this.ghost.type = type;
    this.multi = 0;
    this.hutId = -1;
    this.orders.mode = null;
  }

  stop(): void {
    this.placing = false;
    this.multi = 0;
    this.ghost.update(this.world, null);
    this.tip.style.display = 'none';
  }

  turn(d: number): void {
    this.ghost.facing = (this.ghost.facing + d + 8) % 8;
  }

  private check = (face: number, i: number, j: number, facing: number): PlaceResult => this.world.units.canPlaceHut(PLAYER_VILLAGE, face, i, j, facing, this.placeType);

  private place(shift: boolean): void {
    const g = this.ghost.last;
    if (!g || g.result !== 'ok') return;
    // Step 102: the selected Kin build every plot placed with Shift, one after another (none selected: the nearest idle Kin).
    const ids = this.orders.own();
    const queue = shift || this.multi > 0;
    this.world.issue({ kind: 'placeHut', village: PLAYER_VILLAGE, face: g.face, i: g.i, j: g.j, facing: g.facing, ids, type: this.placeType, queue });
    this.multi++;
    if (!shift) this.stop();
  }

  /**
   * 13a-fix: the building under a screen point: the first whose box (fitted to its drawn size, roof included) the
   * camera ray enters, any building of any tribe, or null. Measured as 'building-pick'.
   */
  buildingAt(x: number, y: number): Building | null {
    const t0 = performance.now();
    const list = this.world.buildings.list;
    // A building never moves: its box's frame and ground height are worked out once (new ones added, gone ones
    // dropped when the list changes); the build progress is read each time.
    if (this.itemsAt !== this.world.buildings.version) {
      this.itemsAt = this.world.buildings.version;
      const live = new Set<number>();
      for (const b of list) {
        live.add(b.id);
        if (this.items.get(b.id)?.type === b.type) continue;
        const { dir, fwd } = hutFrame(b);
        this.items.set(b.id, { id: b.id, type: b.type, up: dir, fwd, base: groundHeight(this._g.set(dir[0], dir[1], dir[2])), progress: b.progress });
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
    return hit ? this.world.units.building(hit.id) ?? null : null;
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

  /** A site the player's Kin can build under a screen point (for right-click = help build), or -1. */
  siteAt = (x: number, y: number): number => {
    const b = this.hutAt(x, y);
    return b && this.world.units.siteOpen(b) ? b.id : -1;
  };

  /** A left click that picked no Kin: select the Hut under it (or nothing). */
  clickEmpty(x: number, y: number): void {
    const b = this.hutAt(x, y);
    this.hutId = b ? b.id : -1;
    this.foeId = b ? -1 : (this.foeAt(x, y)?.id ?? -1);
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

  /** Step 188: the selected finished Dock or Balloon Hut (null if none). */
  yard(): Building | null {
    const b = this.hutId >= 0 ? this.world.units.building(this.hutId) : undefined;
    return b && this.world.units.yardReady(b) && this.world.units.villageOfSite(b) === PLAYER_VILLAGE ? b : null;
  }

  /** Step 188: the panel's Build button (T, Shift + T three): the yard calls the nearest idle Kin. */
  private makeVessels(count: number): void {
    const b = this.yard();
    if (!b) return;
    const U = this.world.units;
    const y = yardInfo(this.world, b, '');
    if (y.room <= 0) this.orders.say(y.full);
    else if (!U.list.some((u) => u.village === PLAYER_VILLAGE && u.type === KIN && !isWarrior(u) && u.state === ALIVE && !u.craft && u.order !== ORDER_TRAIN)) this.orders.say('No Kin to make one');
    else this.world.issue({ kind: 'yardCall', building: b.id, count });
  }

  /** Step 188: one being made is called off (0: the last begun). */
  private callOff(id: number): void {
    const b = this.yard();
    if (b) this.world.issue({ kind: 'yardCancel', building: b.id, id });
  }

  /** Step 188: flies to the empty vehicles ready to climb into, one after another. */
  private showReady(): void {
    const b = this.yard();
    if (!b) return;
    const all = readyVessels(this.world, b);
    if (!all.length) return;
    const v = all[(all.findIndex((x) => x.id === this.shown) + 1) % all.length];
    this.shown = v.id;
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

  /** Step 148: right-click with a Storehouse selected: carriers take its goods to the store there (false: none selected). */
  private storeRight(x: number, y: number): boolean {
    const from = this.store();
    if (!from) return false;
    const hit = this.hutAt(x, y), g = this.cam.screenToGround(x, y, this._g);
    const at = g ? g.clone().normalize().multiplyScalar(SPHERE_UNITS) : null, near = unitsFromCm(500) ** 2;
    const to = this.world.units.stores[PLAYER_VILLAGE].find((s) => s.id !== from && (hit?.id === s.id || (at && (s.centre[0] - at.x) ** 2 + (s.centre[1] - at.y) ** 2 + (s.centre[2] - at.z) ** 2 < near)));
    if (!to) {
      this.orders.say('Right-click another of your Storehouses to send goods there');
      return true;
    }
    this.world.issue({ kind: 'link', village: PLAYER_VILLAGE, from, to: to.id, what: CARRY_FOOD | CARRY_WOOD });
    this.orders.say(to.food ? 'Idle Kin will carry food and wood there' : 'Idle Kin will carry wood there');
    return true;
  }

  /** Step 148: what the selected Storehouse's carriers take (0: they stop). */
  private routeOrder(what: number): void {
    const r = this.world.units.food.routes.get(this.store());
    if (r) this.world.issue({ kind: 'link', village: PLAYER_VILLAGE, from: r.from, to: r.to, what });
  }

  /** Step 148: the selected Storehouse's carriers, in words, and what its buttons show. */
  private routeInfo(b: Building): { line: string; what: number; wood: boolean } | undefined {
    const U = this.world.units, r = U.food.routes.get(b.id);
    const stores = U.stores[PLAYER_VILLAGE] ?? [];
    if (!r) return stores.length > 1 ? { line: 'Right-click another Storehouse: idle Kin carry goods there.', what: 0, wood: false } : undefined;
    const to = stores.find((s) => s.id === r.to), n = U.carriersOn(r);
    const what = r.what === (CARRY_FOOD | CARRY_WOOD) ? 'food and wood' : r.what === CARRY_FOOD ? 'food' : 'wood';
    const full = !!to?.food && r.what === CARRY_FOOD && U.food.stored(r.to) >= FOOD.storeMax;
    return { line: `Sends ${what} to ${to?.food ? 'another Storehouse' : 'the woodpile'} · ${n ? `${n} carrying` : full ? 'it is full there' : 'waiting for goods or idle Kin'}`, what: r.what, wood: !to?.food };
  }

  /**
   * Step 10b: a right-click with a finished lodge selected: on one of its queued Kin, that Kin leaves the line; on the
   * ground, the lodge's rally point. Returns false when there is no lodge selected.
   */
  lodgeRight(x: number, y: number, pts: readonly { id: number; x: number; y: number }[]): boolean {
    if (this.storeRight(x, y)) return true;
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

  /** Step 14d: the player's finished Watch Tower under a screen point (warriors right-click it to man it), or null. */
  towerAt(x: number, y: number): Building | null {
    const b = this.hutAt(x, y);
    return b && this.world.units.towerReady(b) && this.world.units.villageOfSite(b) === PLAYER_VILLAGE ? b : null;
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
    return b && this.world.units.villageOfSite(b) === PLAYER_VILLAGE && this.world.units.bedsOf(b) > 0 && b.fire === 0 && !this.world.units.siteOpen(b) ? b : null;
  }

  /** Step 130: the selected Hut's buttons: grow it now, everyone sent inside comes out, the nearest idle Kin goes in. */
  private hutOrder(what: 'grow' | 'out' | 'in'): void {
    const U = this.world.units;
    const b = this.hutId >= 0 ? U.building(this.hutId) : undefined;
    if (!b || b.type !== HUT) return;
    if (what === 'grow') this.world.issue({ kind: 'growHut', hut: b.id });
    else if (what === 'out') this.world.issue({ kind: 'leaveHut', hut: b.id });
    else {
      const door = U.info(b).door, v = U.villageOfSite(b);
      const d = (u: Unit): number => (u.p[0] - door[0]) ** 2 + (u.p[1] - door[1]) ** 2 + (u.p[2] - door[2]) ** 2;
      const idle = U.list.filter((u) => u.village === v && u.type === KIN && u.role === 0 && u.state === ALIVE && !u.log && !u.vessel && (u.order === ORDER_WANDER || u.order === ORDER_NONE));
      // Someone who lives elsewhere first (those who live here help already).
      idle.sort((a, z) => (a.homeId === b.id ? 1 : 0) - (z.homeId === b.id ? 1 : 0) || d(a) - d(z) || a.id - z.id);
      if (idle.length) this.world.issue({ kind: 'enterHut', ids: [idle[0].id], hut: b.id });
      else this.orders.say('No idle Kin to send inside');
    }
  }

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

  /** Step 182: what can be gathered under the cursor, for the line round it: goods, a grove, a herd or a tree. */
  get hoverThing(): { heap: Heap | null; grove: Grove | null; herd: Herd | null; tree: number } {
    return { heap: this.hoverHeap, grove: this.hoverGrove, herd: this.hoverHerd, tree: this.hoverTree };
  }

  /** Per frame: the ghost and its tooltip, the selected Hut's ring and (a few times a second) its panel. */
  update(pointer: { x: number; y: number }): void {
    if (this.kin.selected.size || this.placing) this.foeId = -1;
    if (this.kin.selected.size) this.hutId = -1;
    if (this.hutId >= 0) this.foeId = -1;
    if (this.placing) {
      this.ghost.update(this.world, pointer.x >= 0 ? this.cam.screenToGround(pointer.x, pointer.y) : null, this.check);
      const g = this.ghost.last;
      if (g) {
        const ok = g.result === 'ok';
        const own = this.orders.own().length;
        const t = this.placeType;
        const name = isLodge(t) ? LODGES[t - LODGE_SHIELD].name : t === TOWER ? 'Watch Tower' : t === DOCK ? 'Dock' : t === BALLOON_HUT ? 'Balloon Hut' : t === CAMPFIRE ? 'Campfire' : t === CIRCLE ? 'Spirit Circle' : t === STOREHOUSE ? 'Storehouse' : 'Hut';
        const most = maxBuildersOf(t, 0);
        const where = g.snapped ? ' · moved to the nearest spot that fits' : '';
        const why = t === DOCK && !ok ? ' · no Dock spot near: look along the coast' : '';
        const text = ok ? `${name} · ${woodNeedOf(t, 0)} wood · ${own ? `${Math.min(own, most)} selected Kin build it` : 'the 3 nearest idle Kin build it'}${where}` : REASONS[g.result as Exclude<PlaceResult, 'ok'>] + why;
        if (this.tip.textContent !== text) this.tip.textContent = text;
        this.tip.classList.toggle('ok', ok);
        this.tip.style.display = '';
        this.tip.style.left = `${pointer.x}px`;
        this.tip.style.top = `${pointer.y}px`;
      } else this.tip.style.display = 'none';
    }
    const b = this.hutId >= 0 ? this.world.units.building(this.hutId) : undefined;
    if (!b) {
      this.hutId = -1;
      const foe = this.foeId >= 0 ? this.world.units.building(this.foeId) : undefined;
      if (foe && foe.state !== DESTROYED) this.ring.showBuilding(foe, [1, 0.35, 0.25]);
      else {
        this.foeId = -1;
        this.ring.hide();
      }
    } else this.ring.showBuilding(b, [1, 0.82, 0.45]); // step 50: square to the building (diagonal Huts too)
    this.hoverUpdate(pointer);
    this.hoverNote(pointer);
    this.towerReach(b ?? null);
    this.orders.hud.hidden = !!b;
    if (this.frame++ % 6 === 0) {
      const yard = this.yard();
      this.yardPanel.update(yard ? yardInfo(this.world, yard, TRIBE_DYES[PLAYER_VILLAGE % 4]) : null);
      this.panel.update(b && !yard ? this.info(b) : null);
    }
  }

  /**
   * 13a-fix: the building under the cursor: a faint ring round your own (not the selected one), and with your Kin
   * selected the order a right-click gives there, as a label by the cursor: Train (your finished lodge), Help build
   * (your unfinished plot or building), Pray (your Spirit Circle). The cursor itself is the orders' (OrderInput.update).
   */
  private hoverUpdate(pointer: { x: number; y: number }): void {
    const b = pointer.x >= 0 && !this.placing && !this.settings.open ? this.buildingAt(pointer.x, pointer.y) : null;
    const U = this.world.units;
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
    if (!order && b && mine && this.orders.own().length && this.homeAt(pointer.x, pointer.y) && U.staying(b.id) < U.bedsOf(b)) order = 'Go inside';
    if (!order && !b && kinSel && pointer.x >= 0 && !this.placing && !this.settings.open && this.orders.heapAt(pointer.x, pointer.y)) order = 'Fetch';
    if (!order && !b && kinSel && pointer.x >= 0 && !this.placing && !this.settings.open && this.orders.groveAt(pointer.x, pointer.y)) order = 'Gather food';
    if (!order && !b && kinSel && pointer.x >= 0 && !this.placing && !this.settings.open && this.orders.herdAt(pointer.x, pointer.y)) order = 'Hunt';
    // Step 148: a Storehouse selected, the pointer on another store.
    if (!order && b && mine && b.id !== this.hutId && !this.orders.own().length && this.store() && U.stores[PLAYER_VILLAGE].some((s) => s.id === b.id)) order = 'Send goods here';
    // Step 188: a canoe or balloon your selected people can climb into, with its free seats.
    let label: string = order;
    if (order === 'Make a canoe' || order === 'Make a balloon') label = b && U.yardRoom(b) > 0 ? `${order} · ${VESSEL.wood[b.type === DOCK ? 0 : 1]} wood` : `No room to make more now`;
    const v = pointer.x >= 0 && !this.placing && !this.settings.open && this.orders.own().some((id) => !U.byId(id)?.vessel) ? U.vessels.byId(this.orders.hooks.vesselAt(pointer.x, pointer.y)) : undefined;
    if (v && v.gone < 0) {
      const free = v.seats.filter((s) => !s).length;
      if (free && U.vessels.boardPoint(v) >= 0 && (v.village === PLAYER_VILLAGE || free === v.seats.length)) {
        order = 'Climb in';
        label = v.village === PLAYER_VILLAGE ? `Climb in · ${free} of ${v.seats.length} seats free` : `Take it · ${free} seats`;
      }
    }
    this.hover = b;
    this.hoverOrder = order;
    // Step 22: the building itself is outlined now (main.ts, hover outline); the ground rectangle is no longer shown.
    this.hoverRing.hide();
    if (order) {
      if (this.tag.textContent !== label) this.tag.textContent = label;
      this.tag.style.left = `${pointer.x}px`;
      this.tag.style.top = `${pointer.y}px`;
      this.tag.style.display = '';
    } else this.tag.style.display = 'none';
  }

  /** Step 102: after resting on it a moment: the logs left in a tree; how a building of yours is doing. */
  private hoverNote(pointer: { x: number; y: number }): void {
    const quiet = pointer.x < 0 || this.placing || this.settings.open || this.orders.debug || !!this.orders.mode;
    const b = quiet ? null : this.hover;
    if (this.frame % 6 === 1) this.hoverHeap = quiet || b ? null : this.orders.heapAt(pointer.x, pointer.y);
    if (this.frame % 6 === 1) this.hoverGrove = quiet || b || this.hoverHeap ? null : this.orders.groveAt(pointer.x, pointer.y);
    if (this.frame % 6 === 1) this.hoverHerd = quiet || b || this.hoverHeap || this.hoverGrove ? null : this.orders.herdAt(pointer.x, pointer.y);
    if (quiet || b || this.hoverHeap || this.hoverGrove || this.hoverHerd) this.hoverTree = -1;
    else if (this.frame % 6 === 1) this.hoverTree = this.orders.treeAt(pointer.x, pointer.y);
    if (this.frame % 6 === 1) this.hoverSite = quiet || b ? '' : this.siteNote(pointer.x, pointer.y);
    else if (quiet || b) this.hoverSite = '';
    const mine = !!b && isKinMade(b) && b.state !== DESTROYED && this.world.units.villageOfSite(b) === PLAYER_VILLAGE;
    const on = mine ? `b${b.id}` : this.hoverSite ? 'site' : this.hoverHeap && !quiet ? `k${this.hoverHeap.id}` : this.hoverGrove && !quiet ? `g${this.hoverGrove.id}` : this.hoverHerd && !quiet ? `h${this.hoverHerd.id}` : this.hoverTree >= 0 ? `t${this.hoverTree}` : '';
    const now = performance.now();
    if (on !== this.noteOn) {
      this.noteOn = on;
      this.noteSince = now;
    }
    const show = on !== '' && now - this.noteSince > 300 && !(b && b.id === this.hutId);
    this.note.style.display = show ? '' : 'none';
    if (!show) return;
    this.note.style.left = `${pointer.x}px`;
    this.note.style.top = `${pointer.y}px`;
    if (this.frame % 6 !== 2 && this.note.dataset.on === on) return;
    this.note.dataset.on = on;
    const text = mine ? this.buildingNote(b) : this.hoverSite ? this.hoverSite : this.hoverHeap ? this.heapNote(this.hoverHeap) : this.hoverGrove ? this.groveNote(this.hoverGrove) : this.hoverHerd ? this.herdNote(this.hoverHerd) : this.treeNote(this.hoverTree);
    if (this.note.textContent !== text) this.note.textContent = text;
  }

  private treeNote(t: number): string {
    const W = this.world.woods;
    if (t === this.world.trees.old) return 'The Old Giant: it cannot be felled, but it drops logs';
    const n = W.logs[t];
    return `${W.state[t] === T_FALLEN ? 'Fallen tree' : 'Tree'}: ${n} ${n === 1 ? 'log' : 'logs'} left`;
  }

  private heapNote(h: Heap): string {
    const n = h.logs.length, left = Math.max(1, Math.ceil((h.until - this.world.tick) / 600));
    return `Goods on the ground: ${[h.food ? `${h.food} ${h.food === 1 ? 'basket' : 'baskets'}` : '', n ? `${n} ${n === 1 ? 'log' : 'logs'}` : ''].filter(Boolean).join(', ')} · anyone can take them · gone in ${left} min`;
  }

  private herdNote(h: Herd): string {
    const live = Herds.live(h), meat = Herds.meat(h);
    return [`Herd of ${live}`, meat ? `${meat} ${meat === 1 ? 'basket' : 'baskets'} to fetch` : `${HERD.baskets} baskets each`, live >= 2 ? '' : live ? 'too few to grow back' : 'hunted out: another will come', this.world.units.hasStorehouse(PLAYER_VILLAGE) ? '' : 'build a Storehouse to hunt'].filter(Boolean).join(' · ');
  }

  private groveNote(g: Grove): string {
    const near = this.world.units.hasStorehouse(PLAYER_VILLAGE);
    return `${GROVE_LOOKS[g.terrain]?.name ?? 'Fruit'}: ${g.food} of ${g.max} baskets${g.bare ? ' · picked bare: it grows back slowly' : ''}${near ? '' : ' · build a Storehouse to gather it'}`;
  }

  private buildingNote(b: Building): string {
    const i = this.info(b);
    if (this.world.units.siteOpen(b)) return [i.title, i.state, i.wood].filter(Boolean).join(' · ');
    if (b.type === HUT) return [i.title, `${i.hut?.occupants ?? 0} of ${i.hut?.beds ?? 0} inside`, i.birth, i.wood].filter(Boolean).join(' · ');
    const t = i.lodge?.train;
    if (t) return [i.title, t.left, t.line.length > 1 ? `${t.line.length} in line` : '', t.repeat ? 'keeps training' : '', i.wood].filter(Boolean).join(' · ');
    return [i.title, i.lodge?.trains ?? i.state, i.wood].filter(Boolean).join(' · ');
  }

  /** Step 102: rings on the ground for a Watch Tower: how far an Emberthrower on it throws (amber) and how far it sees (pale). */
  private towerReach(selected: Building | null): void {
    const g = this.reach;
    if (!g) return;
    let at: { face: number; i: number; j: number } | null = null;
    if (this.placing) at = this.placeType === TOWER && this.ghost.last ? this.ghost.last : null;
    else {
      const b = selected ?? this.hover;
      if (b && b.type === TOWER && b.state !== DESTROYED && this.world.units.villageOfSite(b) === PLAYER_VILLAGE) at = b;
    }
    const key = at ? `${at.face}:${at.i}:${at.j}:${this.world.terrain.version}` : '';
    if (key === this.reachKey) return;
    this.reachKey = key;
    if (!at) {
      g.hide();
      return;
    }
    const G = this.world.units.graph, p = G.idOf[at.face][pointIndex(at.i, at.j)];
    const c = this._g.set(G.pos[p * 3], G.pos[p * 3 + 1], G.pos[p * 3 + 2]).normalize().multiplyScalar(R).clone();
    const fire = (COMBAT.fireRangeCm * LAND.perchRangePct) / 10000;
    g.begin();
    g.ring(c, fire - 0.22, fire + 0.22, REACH_FIRE, 0.75, 0.75, 120);
    g.ring(c, fire - 3, fire - 0.22, REACH_FIRE, 0, 0.14, 120);
    g.ring(c, VISION.towerM - 0.18, VISION.towerM + 0.18, REACH_SIGHT, 0.5, 0.5, 160);
    g.end();
  }

  /** The selected Hut's panel, from the rules. */
  private info(b: Building): HutInfo {
    if (isLodge(b.type)) return this.lodgeInfo(b);
    if (b.type === TOWER) return this.towerInfo(b);
    if (isYard(b.type)) return this.yardInfo(b);
    if (b.type === STOREHOUSE) return this.storeInfo(b);
    const U = this.world.units;
    const growing = b.fromSize >= 0;
    const built = b.progress >= PROGRESS_FULL && !growing;
    const open = U.siteOpen(b);
    let state = 'Lived in';
    if (open) {
      const treesLeft = b.trees.filter((t) => this.world.woods.state[t] !== 4).length;
      let s = 0;
      for (let k = 0; k < STAGE_STARTS.length; k++) if (b.progress >= STAGE_STARTS[k]) s = k;
      const stage = STAGES[Math.min(3, Math.max(0, s - 1))];
      const pct = Math.round((b.progress / PROGRESS_FULL) * 100);
      if (treesLeft) state = `Clearing ${treesLeft === 1 ? 'a tree' : `${treesLeft} trees`}`;
      else if (b.levelNeed > 0 && b.levelWork < b.levelNeed) state = `Levelling the plot ${Math.round((b.levelWork / b.levelNeed) * 100)}%`;
      else state = `${growing ? `Growing to ${SIZES[b.size].toLowerCase()}: ` : 'Building: '}${b.progress > 0 ? stage : 'footings'} ${pct}%`;
    } else if (!built && !growing) state = 'Unfinished';
    const cap = U.capOf(b);
    const res = U.residents.get(b.id) ?? 0;
    const size = growing ? b.fromSize : b.size;
    const nv = this.world.terrain.villages.length;
    const v = U.villageOfSite(b) % nv;
    // Step 130: the birth bar and the growth bar, each with how fast it goes and why.
    const secs = (t: number): string => (t >= 60 ? `${Math.floor(t / 60)} min ${t % 60} s` : `${t} s`);
    const beds = U.bedsOf(b), occ = Math.min(beds, U.occupants.get(b.id) ?? 0), staying = U.staying(b.id);
    const speed = `x${((occ + 1) / 2).toFixed(1)}`;
    let birth = 'Once built';
    if (cap) {
      if (U.population[v] >= U.popCap) birth = 'The tribe is at its most';
      else if (!U.birthRoom(v)) birth = 'Waiting for room: build or grow Huts';
      else birth = `Next Kin in ${secs(Math.max(0, Math.ceil((BUILD.birthFull - b.birthT) / Math.max(1, U.birthGain(b, v, occ)))))} (${speed}${U.food.fed[v] === FED_WELL ? ', well fed' : U.food.fed[v] === FED_HUNGRY ? ', hungry' : ''})`;
    }
    const growReady = U.canGrow(b) && b.growT >= BUILD.growTicks[b.size] * 100;
    let growth = '';
    if (b.size >= 2 && !growing) growth = 'Fully grown';
    else if (growing) growth = `Growing (${b.woodUsed + b.siteWood} of ${b.woodNeed} wood here)`;
    else if (!built) growth = 'Once built';
    else if (growReady) growth = `Grows when ${BUILD.hutWood[b.size + 1]} wood are on the woodpile`;
    else if (!occ) growth = 'Grows only with people inside';
    else growth = `Grows to ${SIZES[b.size + 1].toLowerCase()} in ${secs(Math.ceil((BUILD.growTicks[b.size] * 100 - b.growT) / (500 * (occ + 1))))}`;
    const work = this.workLine(b);
    const wood = work.text;
    const needsWood = open || work.text
      ? work.noWood
      : growReady && this.world.woods.wood[v & 3] < BUILD.hutWood[b.size + 1];
    return {
      title: `${SIZES[growing ? b.size : b.size]} Hut${growing ? ` (from ${SIZES[b.fromSize].toLowerCase()})` : ''}`,
      state, residents: res, cap: cap || BUILD.houses[size], birth, growth, wood, needsWood,
      hut: cap ? {
        occupants: occ, beds, staying,
        birthPart: Math.round((b.birthT / BUILD.birthFull) * 100),
        growPart: U.canGrow(b) ? Math.round(b.growT / BUILD.growTicks[b.size]) : 0,
        growCost: U.canGrow(b) ? U.growCost(b) : 0,
        canAfford: U.canGrow(b) && U.spareWood(v) >= U.growCost(b),
      } : undefined,
      builders: open ? U.crewOf(b.id) : 0, canCancel: open,
    };
  }

  /**
   * Step 12b: the site's work, for its panel: "Waiting for wood: 2 of 5, 1 on the way", "3 building", "Repairing",
   * "No wood nearby" (a site that needs wood with none it can get: no free logs and no tree near it). Empty when the
   * building has no work.
   */
  private workLine(b: Building): { text: string; noWood: boolean } {
    const U = this.world.units;
    const open = U.siteOpen(b);
    const mending = !open && U.repairable(b);
    if (!open && !mending) return { text: '', noWood: false };
    const v = U.villageOfSite(b) % this.world.terrain.villages.length;
    const crew = U.crewOf(b.id);
    const need = U.needOf(b);
    const noWood = need > 0 && b.incoming === 0 && !U.canSupply(v, b);
    const parts: string[] = [];
    if (mending) {
      const logs = Math.ceil((HEALTH_FULL - b.health - b.mend) / BUILD.repairPerLog);
      parts.push(crew && (b.siteWood || b.mend) ? `Repairing (${Math.round((b.health / HEALTH_FULL) * 100)}%)` : `Damaged: ${b.siteWood} of ${logs} wood here${b.incoming ? `, ${b.incoming} on the way` : ''}`);
    } else if (!this.world.buildings.woodReady(b) || need > 0) {
      const have = b.woodUsed + b.siteWood;
      parts.push(`${this.world.buildings.woodReady(b) ? 'Wood' : 'Waiting for wood'}: ${have} of ${b.woodNeed}${b.incoming ? `, ${b.incoming} on the way` : ''}`);
    } else parts.push(`All ${b.woodNeed} wood here`);
    if (crew && mending) parts.push(`${crew} building`); // (a site's state line already says who is building)
    if (noWood) parts.push('No wood nearby');
    return { text: parts.join(' · '), noWood };
  }

  /** Step 10a: a lodge's panel: its name, what it trains, the stage and wood as a Hut's (no residents or growth). */
  /** Step 14d: the Watch Tower's panel: building, or finished with who stands on it. */
  private towerInfo(b: Building): HutInfo {
    const U = this.world.units;
    const open = U.siteOpen(b);
    const built = b.progress >= PROGRESS_FULL;
    let state = built ? 'Finished: it sees 45 m round' : 'Unfinished';
    if (open) {
      const treesLeft = b.trees.filter((t) => this.world.woods.state[t] !== 4).length;
      let s = 0;
      for (let k = 0; k < STAGE_STARTS.length; k++) if (b.progress >= STAGE_STARTS[k]) s = k;
      const stage = ['footings', 'legs', 'platform', 'parapet'][Math.min(3, Math.max(0, s - 1))];
      const pct = Math.round((b.progress / PROGRESS_FULL) * 100);
      if (treesLeft) state = `Clearing ${treesLeft === 1 ? 'a tree' : `${treesLeft} trees`}`;
      else if (b.levelNeed > 0 && b.levelWork < b.levelNeed) state = `Levelling the plot ${Math.round((b.levelWork / b.levelNeed) * 100)}%`;
      else state = `Building: ${b.progress > 0 ? stage : 'footings'} ${pct}%`;
    }
    const work = this.workLine(b);
    const up = U.list.find((u) => u.onTower && u.tower === b.id);
    const who = up ? `${WARRIOR_NAMES[up.role] ?? 'A warrior'} on the platform: sees 45 m round` : 'No one on the platform: right-click it with warriors';
    return {
      title: 'Watch Tower', state, residents: 0, cap: 0, birth: '', growth: '',
      wood: work.text,
      needsWood: work.noWood,
      builders: open ? U.crewOf(b.id) : 0, canCancel: open,
      lodge: { trains: built ? who : 'Sees 45 m round once built; a warrior can stand on its platform.', ready: built, tower: true },
    };
  }

  /** Step 16a: a Dock or Balloon Hut: building it, then who is making a vessel there and how many the tribe has. */
  private yardInfo(b: Building): HutInfo {
    const U = this.world.units;
    const open = U.siteOpen(b);
    const built = b.progress >= PROGRESS_FULL;
    const dock = b.type === DOCK;
    const what = dock ? 'canoe' : 'balloon';
    let state = built ? 'Finished' : 'Unfinished';
    if (open) {
      const treesLeft = b.trees.filter((t) => this.world.woods.state[t] !== 4).length;
      const pct = Math.round((b.progress / PROGRESS_FULL) * 100);
      if (treesLeft) state = `Clearing ${treesLeft === 1 ? 'a tree' : `${treesLeft} trees`}`;
      else if (b.levelNeed > 0 && b.levelWork < b.levelNeed) state = `Levelling the plot ${Math.round((b.levelWork / b.levelNeed) * 100)}%`;
      else state = `Building ${pct}%`;
    }
    // (Step 188: once it is finished its own panel shows it, ui/yardPanel.ts; this line is the hover note.)
    const y = built ? yardInfo(this.world, b, '') : null;
    const line = !y ? '' : y.jobs.length ? `${y.jobs.length > 1 ? `${y.jobs.length} ${what}s · ` : `A ${what} · `}${y.jobs[0].doing.toLowerCase()}${y.jobs[0].part ? ` ${y.jobs[0].part}%` : ''}` : y.ready ? `${y.ready} ${y.ready === 1 ? what : `${what}s`} ready` : `Click it to build a ${what}`;
    const work = this.workLine(b);
    return {
      title: dock ? 'Dock' : 'Balloon Hut', state, residents: 0, cap: 0, birth: '', growth: '',
      wood: work.text, needsWood: work.noWood,
      builders: open ? U.crewOf(b.id) : 0, canCancel: open,
      lodge: { trains: built ? line : `Once built, Kin make ${what}s here; ${VESSEL.seats[dock ? 0 : 1] === 5 ? 'five' : 'two'} people sit in each.`, ready: built, tower: true },
    };
  }

  /** Step 144: a Storehouse: building it, then what it holds. */
  private storeInfo(b: Building): HutInfo {
    const U = this.world.units;
    const open = U.siteOpen(b);
    const built = b.progress >= PROGRESS_FULL;
    let state = built ? 'Finished' : 'Unfinished';
    if (open) {
      const treesLeft = b.trees.filter((t) => this.world.woods.state[t] !== 4).length;
      if (treesLeft) state = `Clearing ${treesLeft === 1 ? 'a tree' : `${treesLeft} trees`}`;
      else if (b.levelNeed > 0 && b.levelWork < b.levelNeed) state = `Levelling the plot ${Math.round((b.levelWork / b.levelNeed) * 100)}%`;
      else state = `Building ${Math.round((b.progress / PROGRESS_FULL) * 100)}%`;
    }
    const food = U.food.stored(b.id), wood = this.world.woods.pile.get(b.id) ?? 0;
    const near = U.grovesNear(b).length;
    const line = `Food ${food} of ${FOOD.storeMax} baskets · ${wood} wood. ${food >= FOOD.storeMax ? 'It is full of food.' : near ? `Idle Kin gather from the ${near === 1 ? 'grove' : `${near} groves`} near it.` : 'No fruit within 40 m: right-click a grove or a herd with Kin to bring food here.'}`;
    const work = this.workLine(b);
    return {
      title: 'Storehouse', state, residents: 0, cap: 0, birth: '', growth: '',
      wood: work.text, needsWood: work.noWood,
      builders: open ? U.crewOf(b.id) : 0, canCancel: open,
      lodge: { trains: built ? line : 'Once built, Kin bring wood and food to the nearest one.', ready: built, tower: true },
      route: built ? this.routeInfo(b) : undefined,
    };
  }

  private lodgeInfo(b: Building): HutInfo {
    const U = this.world.units;
    const L = LODGES[b.type - LODGE_SHIELD];
    const open = U.siteOpen(b);
    const built = b.progress >= PROGRESS_FULL;
    let state = built ? 'Finished: it stands ready' : 'Unfinished';
    if (open) {
      const treesLeft = b.trees.filter((t) => this.world.woods.state[t] !== 4).length;
      let s = 0;
      for (let k = 0; k < STAGE_STARTS.length; k++) if (b.progress >= STAGE_STARTS[k]) s = k;
      const stage = STAGES[Math.min(3, Math.max(0, s - 1))];
      const pct = Math.round((b.progress / PROGRESS_FULL) * 100);
      const dig = b.type === LODGE_SHIELD + 3;
      if (treesLeft) state = `Clearing ${treesLeft === 1 ? 'a tree' : `${treesLeft} trees`}`;
      else if (b.levelNeed > 0 && b.levelWork < b.levelNeed) state = `${dig ? 'Digging the pit' : 'Levelling the plot'} ${Math.round((b.levelWork / b.levelNeed) * 100)}%`;
      else state = `Building: ${b.progress > 0 ? stage : 'footings'} ${pct}%`;
    }
    const work = this.workLine(b);
    // Step 10b: the training line (one inside, up to four waiting), the time left, the rally point.
    const q = U.queueOf(b.id);
    const line = (q?.ids ?? []).map((id) => {
      const u = U.byId(id);
      const look = kinLook(u ? u.appearance : 0);
      return { id, inside: !!u?.inside, skin: SKIN_TONES[Math.max(0, Math.min(4, Math.round(look.skin)))], hair: HAIR_TONES[Math.max(0, Math.min(3, Math.round(look.hairTone)))], man: look.man };
    });
    // Step 135: training runs on mana: what it has of what it needs, and how long at the rate it gets now.
    const inside = !!line.length && line[0].inside;
    const cost = WAR.trainMana[b.type - LODGE_SHIELD] * 1000;
    const got = inside ? Math.min(cost, q!.got) : 0;
    const T = U.spells.tribes[U.villageOfSite(b)];
    const rate = T ? Spells.shares(T).lodge / 60 : 0;
    const mana = `${Math.floor(got / 1000)} of ${Math.round(cost / 1000)} mana`;
    const train = built ? {
      line, max: queueMaxOf(b.type - LODGE_SHIELD), progress: got / cost,
      left: q?.off ? `Paused: takes no mana${inside ? ` · ${mana}` : ''}` : inside ? `${L.one}: ${mana}${rate > 0 ? ` · ${Math.max(1, Math.ceil((cost - got) / rate))} s` : ''}` : line.length ? 'The first in line is going in' : `No one in line · ${Math.round(cost / 1000)} mana each`,
      rally: q?.rally ? 'Rally point set · right-click the ground to move it' : 'No rally point: they stand in the lodge yard · right-click the ground to set one',
      made: q?.made ?? 0, repeat: !!q?.repeat, off: !!q?.off,
    } : undefined;
    return {
      title: L.name, state, residents: 0, cap: 0, birth: '', growth: '',
      wood: work.text,
      needsWood: work.noWood,
      builders: open ? U.crewOf(b.id) : 0, canCancel: open || !!line.length,
      lodge: { trains: L.trains, ready: built, train },
    };
  }
}
