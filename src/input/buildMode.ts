import * as THREE from 'three/webgpu';
import type { World } from '../sim';
import { HUT, isKinBuilt, isLodge, LODGE_SHIELD, PROGRESS_FULL, STAGE_STARTS, woodNeedOf, type Building, type PlaceResult } from '../sim/buildings';
import { BUILD } from '../sim/economy';
import {
  EVE_FIRE, EVE_HOME, EVE_INSIDE, EVE_NONE, EVE_SEAT, EVE_DANCE, JOB_BRING, JOB_FETCH, JOB_LEVEL, JOB_TREE, JOB_CUT, JOB_WAIT, JOB_WORK,
  ORDER_BUILD, ORDER_CHOP, ORDER_HAUL, ORDER_MOVE, ORDER_NONE, ORDER_TASK, ORDER_WANDER, type Unit,
} from '../sim/units';
import { TICKS_PER_SECOND } from '../sim/world';
import type { GameCamera } from '../render/camera';
import { hutFrame, type PlacementGhost } from '../render/hutGame';
import type { KinView } from '../render/kin';
import { R } from '../render/terrainMath';
import { HutPanel, type HutInfo } from '../ui/hutPanel';
import { PLAYER_VILLAGE, type OrderInput } from './orders';

/** What a plot that can't go somewhere says (the ghost's tooltip). */
const REASONS: Record<Exclude<PlaceResult, 'ok'>, string> = {
  area: 'Outside the village area',
  edge: 'Too near the edge of the land',
  water: 'Water',
  steep: 'Too steep',
  level: 'Too steep (the ground falls away)',
  tree: 'A tree is in the way',
  boulder: 'A boulder is in the way',
  occupied: 'Overlapping another building',
  walkway: 'Keep a walkway clear round buildings',
  facing: 'Turn the plot',
};

const SIZES = ['Small', 'Medium', 'Large'] as const;
const STAGES = ['footings', 'frame', 'walls', 'roof'] as const;

/** Step 10a: the four warrior lodges (rules types 4-7): name, what each trains (one line). */
export const LODGES: readonly { type: number; name: string; trains: string }[] = [
  { type: LODGE_SHIELD, name: 'Shieldbearer lodge', trains: 'Trains Shieldbearers: the front line, shield and spear.' },
  { type: LODGE_SHIELD + 1, name: 'Emberthrower lodge', trains: 'Trains Emberthrowers: they hurl burning pots from range.' },
  { type: LODGE_SHIELD + 2, name: 'Truthsinger lodge', trains: 'Trains Truthsingers: their drums and songs steady the tribe.' },
  { type: LODGE_SHIELD + 3, name: 'Shade lodge', trains: 'Trains Shades: unseen scouts who strike from hiding.' },
];
/** A building's name in a sentence ('a Hut', 'the Shade lodge'). */
export function siteName(type: number): string {
  return isLodge(type) ? `the ${LODGES[type - LODGE_SHIELD].name}` : 'a Hut';
}

/** A Kin's doing in a few words (the portrait's caption); `site` names what they build (default a Hut). */
export function kinDoing(u: Unit, site = 'a Hut'): string {
  if (u.order === ORDER_BUILD) {
    if (u.job === JOB_LEVEL) return site === 'the Shade lodge' ? 'Digging the Shade lodge pit' : site === 'a Hut' ? 'Levelling a Hut plot' : `Levelling the plot for ${site}`;
    if (u.job === JOB_WORK) return `Building ${site}`;
    if (u.job === JOB_FETCH) return 'Fetching wood from the woodpile';
    if (u.job === JOB_BRING) return `Carrying wood to ${site}`;
    if (u.job === JOB_WAIT) return 'Waiting for wood';
    if (u.job === JOB_TREE || u.job === JOB_CUT) return 'Clearing a tree off a plot';
    return 'Going to build';
  }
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
  private multi = 0;
  private wheelAt = 0;
  private frame = 0;
  private readonly tip = document.createElement('div');
  readonly panel: HutPanel;
  private readonly _g = new THREE.Vector3();

  constructor(
    private readonly world: World,
    private readonly kin: KinView,
    private readonly cam: GameCamera,
    private readonly orders: OrderInput,
    private readonly ghost: PlacementGhost,
    private readonly ring: PlacementGhost,
    canvas: HTMLElement,
    private readonly settings: { open: boolean; show(on: boolean): void },
  ) {
    this.tip.className = 'plot-tip';
    this.tip.style.display = 'none';
    document.body.appendChild(this.tip);
    this.panel = new HutPanel(() => this.cancel());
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
    // The selected Kin build the first plot; later Shift-placed plots get the nearest idle Kin.
    const ids = this.multi === 0 ? this.orders.own() : [];
    this.world.issue({ kind: 'placeHut', village: PLAYER_VILLAGE, face: g.face, i: g.i, j: g.j, facing: this.ghost.facing, ids, type: this.placeType });
    this.multi++;
    if (!shift) this.stop();
  }

  /** The player's Hut or lodge (or plot) under a screen point, or null (a lodge's plot is wider: 6 m). */
  hutAt(x: number, y: number): Building | null {
    const p = this.cam.screenToGround(x, y, this._g);
    if (!p) return null;
    let best: Building | null = null, bd = Infinity;
    for (const b of this.world.buildings.list) {
      if (!isKinBuilt(b.type) || this.world.units.villageOfSite(b) !== PLAYER_VILLAGE) continue;
      const { dir } = hutFrame(b);
      const d = (dir[0] * R - p.x) ** 2 + (dir[1] * R - p.y) ** 2 + (dir[2] * R - p.z) ** 2;
      if (d < bd && d < (isLodge(b.type) ? 6 * 6 : 5.5 * 5.5)) {
        bd = d;
        best = b;
      }
    }
    return best;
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
  }

  private cancel(): void {
    const b = this.hutId >= 0 ? this.world.units.building(this.hutId) : undefined;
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
      if (this.placing) {
        this.stop();
        take();
      } else if (this.settings.open) {
        this.settings.show(false);
        take();
      } else if (this.hutId >= 0) {
        this.hutId = -1;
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
  }

  /** Per frame: the ghost and its tooltip, the selected Hut's ring and (a few times a second) its panel. */
  update(pointer: { x: number; y: number }): void {
    if (this.kin.selected.size) this.hutId = -1;
    if (this.placing) {
      this.ghost.update(this.world, pointer.x >= 0 ? this.cam.screenToGround(pointer.x, pointer.y) : null, this.check);
      const g = this.ghost.last;
      if (g) {
        const ok = g.result === 'ok';
        const own = this.multi === 0 ? this.orders.own().length : 0;
        const t = this.placeType;
        const name = isLodge(t) ? LODGES[t - LODGE_SHIELD].name : 'Hut';
        const most = isLodge(t) ? BUILD.lodgeMaxBuilders : BUILD.maxBuilders;
        const text = ok ? `${name} · ${woodNeedOf(t, 0)} wood · ${own ? `${Math.min(own, most)} selected Kin build it` : 'the 3 nearest idle Kin build it'}` : REASONS[g.result as Exclude<PlaceResult, 'ok'>];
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
      this.ring.hide();
    } else this.ring.show(b.face, b.cells, b.facing, [1, 0.82, 0.45]);
    this.orders.hud.hidden = !!b;
    if (this.frame++ % 6 === 0) this.panel.update(b ? this.info(b) : null);
  }

  /** The selected Hut's panel, from the rules. */
  private info(b: Building): HutInfo {
    if (isLodge(b.type)) return this.lodgeInfo(b);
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
    let birth = 'Not lived in yet';
    if (cap) {
      if (res === 0) birth = 'Not lived in yet';
      else if (U.population[v] >= BUILD.popCap) birth = 'The tribe is at its most';
      else if (U.population[v] >= U.housing[v] + BUILD.birthSlack) birth = 'Waiting for room in the village';
      else birth = `Next Kin in ${Math.max(0, Math.ceil((BUILD.birthTicks[size] - b.birthT) / TICKS_PER_SECOND))} s`;
    }
    let growth = '';
    if (b.size >= 2 && !growing) growth = 'Fully grown';
    else if (growing) growth = `Growing (${b.woodUsed + b.siteWood} of ${b.woodNeed} wood here)`;
    else if (!built) growth = 'Once built and full';
    else if (res < cap) growth = `Grows once full (${res} of ${cap})`;
    else if (b.fullSince < 0) growth = 'Full';
    else {
      const left = Math.ceil((BUILD.growFullTicks[b.size] - (this.world.tick - b.fullSince)) / TICKS_PER_SECOND);
      growth = left > 0 ? `Grows to ${SIZES[b.size + 1].toLowerCase()} in ${left} s` : `Grows when ${BUILD.hutWood[b.size + 1]} wood are on the woodpile`;
    }
    const short = open ? U.siteShort(b) : 0;
    const wood = open ? `${b.siteWood} on site · ${b.woodUsed} built in · ${b.woodNeed} needed` : '';
    const needsWood = open
      ? short > 0 && this.world.woods.wood[v & 3] < short
      : built && b.fullSince >= 0 && b.size < 2 && this.world.tick - b.fullSince >= BUILD.growFullTicks[b.size] && this.world.woods.wood[v & 3] < BUILD.hutWood[b.size + 1];
    return {
      title: `${SIZES[growing ? b.size : b.size]} Hut${growing ? ` (from ${SIZES[b.fromSize].toLowerCase()})` : ''}`,
      state, residents: res, cap: cap || BUILD.houses[size], birth, growth, wood, needsWood,
      builders: open ? U.crewOf(b.id) : 0, canCancel: open,
    };
  }

  /** Step 10a: a lodge's panel: its name, what it trains, the stage and wood as a Hut's (no residents or growth). */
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
    const nv = this.world.terrain.villages.length;
    const v = U.villageOfSite(b) % nv;
    const short = open ? U.siteShort(b) : 0;
    return {
      title: L.name, state, residents: 0, cap: 0, birth: '', growth: '',
      wood: open ? `${b.siteWood} on site · ${b.woodUsed} built in · ${b.woodNeed} needed` : '',
      needsWood: open && short > 0 && this.world.woods.wood[v & 3] < short,
      builders: open ? U.crewOf(b.id) : 0, canCancel: open,
      lodge: { trains: L.trains, ready: built },
    };
  }
}
