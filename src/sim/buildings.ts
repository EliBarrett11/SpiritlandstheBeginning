import { GRID_N } from './planetConstants';
import { pointIndex } from './cube';
import type { Terrain } from './terrain';
import type { TreeList } from './trees';
import { KIND_ARCH, KIND_OLD_GIANT, type BoulderList } from './boulders';
import { BUILD } from './economy';

/**
 * Buildings (step 6b: the Hut only). Pure, integer-only and deterministic.
 *
 * A building stands on whole cells of one cube face (cells about 3 m). The Hut reserves 2 x 4 cells from the moment
 * it is placed, so it can grow in place. Its long axis is the door axis; it can face any of 8 directions. Diagonal
 * facings use a two-cell-wide diagonal staircase of 8 cells.
 *
 * Placing a plot levels its corner points to one height (the median), with half the change on one ring of points
 * around it, so the ground visibly changes. Progress, growth and damage are driven by commands (debug for now, no
 * Kin yet); fire spreads and burns on the 10 Hz clock.
 */

export const HUT = 0;
/** Step 8: every village's Campfire (2 x 2 cells) and Spirit Circle (3 x 3 cells), placed when the world is made. */
export const CAMPFIRE = 1;
export const CIRCLE = 2;
/** Step 9a: every village's woodpile (2 x 1 cells, long side towards the centre), next to the centre. */
export const WOODPILE = 3;
/**
 * Step 10a: the four warrior lodges (3 x 3 cells, any of 8 facings), placed and built by Kin like the Hut. The Shade
 * lodge is half sunken: its plot is dug about a metre down, with a ramp to its door.
 */
export const LODGE_SHIELD = 4;
export const LODGE_EMBER = 5;
export const LODGE_TRUTH = 6;
export const LODGE_SHADE = 7;
/** Step 50 (Elliott): the Shieldbearer, Emberthrower and Truthsinger lodges stand on 4 x 4 cells (was 3 x 3); the
 *  Shade's pit-house on a small Hut's plot (hutCells). */
export const LODGE_CELLS = 4;
/** Step 14d: the Watch Tower (2 x 2 cells, any of 8 facings): it sees far, and a warrior can be posted on its platform. */
export const TOWER = 8;
export const TOWER_CELLS = 2;
/**
 * Step 16a: the Dock (2 x 4 cells, straight facings only): its back half on the shore, its front half (the pier) over
 * water. Its facing looks out over the water. Kin make canoes at it.
 */
export const DOCK = 9;
/** Step 16a: the Balloon Hut (3 x 3 cells, any of 8 facings): Kin make balloons at it. */
export const BALLOON_HUT = 10;
export const BALLOON_CELLS = 3;
/** Step 144: the Storehouse (3 x 3 cells, any of 8 facings): keeps wood and food; as many as you like, away from home too. */
export const STOREHOUSE = 11;
export const STOREHOUSE_CELLS = 3;
export const BUILDING_TYPE_NAMES = ['Hut', 'Campfire', 'Spirit Circle', 'Woodpile', 'Shieldbearer lodge', 'Emberthrower lodge', 'Truthsinger lodge', 'Shade lodge', 'Watch Tower', 'Dock', 'Balloon Hut', 'Storehouse'] as const;
/**
 * Step 16a: the Dock's water rules (cm against sea level). The shore half stands on dry land (above dryCm; a low beach is
 * raised to BUILDING_RULES.minHeightCm like any plot) no higher than highCm (never on a cliff top); the first row out is
 * in the water (below wetCm) and the pier's tip deep enough to float a canoe (below tipCm).
 */
export const DOCK_RULES = { wetCm: 0, tipCm: -40, dryCm: -5, highCm: 300 } as const;
/** Step 10a: whether a building type is one of the four warrior lodges. */
export const isLodge = (type: number): boolean => type >= LODGE_SHIELD && type <= LODGE_SHADE;
/** Step 10a: the types the Kin build from the build bar (the Hut and the four lodges). */
export const isKinBuilt = (type: number): boolean => type === HUT || isLodge(type) || type === TOWER || type === DOCK || type === BALLOON_HUT || type === STOREHOUSE;
/** Step 57 (Elliott): the Campfire and Spirit Circle are built from the build bar too (the first ones come with the village). */
export const isFeature = (type: number): boolean => type === CAMPFIRE || type === CIRCLE;
/** Step 57: a type the build bar places (Kin build it). */
export const isPlotType = (type: number): boolean => isKinBuilt(type) || isFeature(type);
/** Step 57: a building the Kin build or built: the Kin-built types, and a Campfire or Spirit Circle placed from the build bar. */
export const isKinMade = (b: { type: number; kin: number }): boolean => isKinBuilt(b.type) || (isFeature(b.type) && b.kin === 1);
/** Step 16a: a building that makes vessels (the Dock canoes, the Balloon Hut balloons). */
export const isYard = (type: number): boolean => type === DOCK || type === BALLOON_HUT;
/** Step 10a: footprint cells (i, j pairs) of a building type placed on grid point (i, j) facing `facing`. */
export function typeCells(type: number, i: number, j: number, facing: number): number[] {
  if (type === DOCK) return dockCells(i, j, facing);
  if (type === BALLOON_HUT) return squareCells(i, j, BALLOON_CELLS);
  if (type === STOREHOUSE) return squareCells(i, j, STOREHOUSE_CELLS);
  if (type === LODGE_SHADE) return hutCells(i, j, facing);
  if (type === CIRCLE) return squareCells(i, j, CIRCLE_CELLS);
  if (type === CAMPFIRE) return squareCells(i, j, CAMPFIRE_CELLS);
  return isLodge(type) ? squareCells(i, j, LODGE_CELLS) : type === TOWER ? squareCells(i, j, TOWER_CELLS) : hutCells(i, j, facing);
}
/** Step 10a: the logs each stage (footings, frame, walls, roof) of a building's current size takes. */
export function stageWoodRow(type: number, size: number): readonly number[] {
  if (type === DOCK) return BUILD.dockStageWood;
  if (type === BALLOON_HUT) return BUILD.balloonStageWood;
  if (type === STOREHOUSE) return BUILD.storeStageWood;
  if (type === CAMPFIRE) return BUILD.campfireStageWood;
  if (type === CIRCLE) return BUILD.circleStageWood;
  return isLodge(type) ? BUILD.lodgeStageWood[type - LODGE_SHIELD] : type === TOWER ? BUILD.towerStageWood : BUILD.stageWood[size];
}
/** Step 10a: the logs a new building of this type (size) needs in all. */
export function woodNeedOf(type: number, size: number): number {
  if (type === DOCK) return BUILD.dockWood;
  if (type === BALLOON_HUT) return BUILD.balloonWood;
  if (type === STOREHOUSE) return BUILD.storeWood;
  if (type === CAMPFIRE) return BUILD.campfireWood;
  if (type === CIRCLE) return BUILD.circleWood;
  return isLodge(type) ? BUILD.lodgeWood[type - LODGE_SHIELD] : type === TOWER ? BUILD.towerWood : BUILD.hutWood[size];
}
/** Step 10a: the most builders a site of this type takes. */
/** Step 12b: most builders on a site: by type, and for a Hut by the size it is being built to. */
export function maxBuildersOf(type: number, size = 0): number {
  if (type === DOCK || type === BALLOON_HUT) return BUILD.yardMaxBuilders;
  if (type === STOREHOUSE) return BUILD.storeMaxBuilders;
  if (type === CAMPFIRE) return BUILD.campfireMaxBuilders;
  if (type === CIRCLE) return BUILD.lodgeMaxBuilders;
  return isLodge(type) ? BUILD.lodgeMaxBuilders : type === TOWER ? BUILD.towerMaxBuilders : BUILD.hutMaxBuilders[Math.max(0, Math.min(2, size))];
}

export const SIZE_SMALL = 0;
export const SIZE_MEDIUM = 1;
export const SIZE_LARGE = 2;
export const SIZE_NAMES = ['small', 'medium', 'large'] as const;

export const PLOT = 0;
export const BUILDING = 1;
export const FINISHED = 2;
export const DAMAGED = 3;
export const DESTROYED = 4;
export const STATE_NAMES = ['plot', 'building', 'finished', 'damaged', 'destroyed'] as const;

/** Progress and health are whole numbers out of these. */
export const PROGRESS_FULL = 1000;
export const HEALTH_FULL = 1000;
/**
 * Build stages, as progress (the design sheet): plot 0, footings 0-20 %, frame 20-50 %, walls 50-75 %,
 * thatch 75-100 %, then finished.
 */
export const STAGE_STARTS = [0, 1, 200, 500, 750, 1000] as const;
export const STAGE_NAMES = ['plot', 'footings', 'frame', 'walls', 'roof', 'finished'] as const;

export const BUILDING_RULES = {
  /** Hut footprint, cells across x along the door axis. */
  hutCells: [2, 4] as const,
  /** No point of the plot or its ring may be lower than this (cm above sea; water is at or below 0). */
  minHeightCm: 60,
  /** Highest minus lowest corner of the footprint before levelling: steeper ground is refused. */
  maxRangeCm: 300,
  /** Levelling may move no corner further than this (about 2 m). */
  maxLevelChangeCm: 200,
  /** Footprint points keep this many points away from a face edge (the plot and its ring stay on one face). */
  edgeMargin: 2,
  /** Health lost per damage command: three visible steps, the fourth destroys. */
  damageStep: 250,
  /** Fire: strength 1..1000 grows this much per tick (it spreads over the roof in about 12 s)... */
  fireGrowPerTick: 8,
  /** ...and burns 1 + strength / this health per tick (a full fire destroys a Hut in about half a minute). */
  fireHealthDiv: 250,
  /** Fire dies down this much per tick once the Hut is destroyed. */
  fireDecayPerTick: 10,
  /** A destroyed Hut's charred frame and ash fade away over this many ticks (about a minute); the plot remains. */
  ruinTicks: 600,
} as const;

/** The 8 facings in a face's (i, j) grid: 0 = +i, then anticlockwise in 45 degree steps. */
export const FACING_DIRS: readonly (readonly [number, number])[] = [
  [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1],
];

export interface Building {
  readonly id: number;
  readonly type: number;
  readonly face: number;
  /** The grid point the plot was placed on (the footprint's middle). */
  readonly i: number;
  readonly j: number;
  /** 0..7, see FACING_DIRS: the way the door looks. */
  readonly facing: number;
  /** Footprint cells, as i, j pairs on `face`. */
  readonly cells: readonly number[];
  /** Footprint centre in 1/16 cell units along i and j (the mean of the cells' centres). */
  readonly cx16: number;
  readonly cy16: number;
  /** The plot's levelled height, cm. */
  readonly levelCm: number;
  size: number;
  /** While growing: the size it grew from (its old parts stand until the new frame is up); -1 otherwise. */
  fromSize: number;
  state: number;
  /** 0..PROGRESS_FULL of the current size. */
  progress: number;
  /** 0..HEALTH_FULL. */
  health: number;
  /** Fire strength, 0 (none) .. 1000. */
  fire: number;
  /** Tick it was destroyed, or -1. */
  destroyedTick: number;
  // ---- step 9b: built by Kin
  /** The village it belongs to (-1: the nearest, worked out by the units' rules). */
  village: number;
  /** 1 when its progress comes from Kin's work and wood (a placed plot, a Hut growing by itself); 0 debug-driven. */
  kin: number;
  /** Logs lying on the site, logs used in its stages so far (this size), and logs this size needs in all. */
  siteWood: number;
  woodUsed: number;
  woodNeed: number;
  /** Levelling done and needed (builder-ticks); the ground has moved levelStep of BUILD.levelSteps steps. */
  levelWork: number;
  levelNeed: number;
  levelStep: number;
  /** Builders' work so far this size (x100 builder-ticks). */
  work: number;
  /** Before levelling: each point to move (i, j, height before, height after), kept until it is level. */
  levelPts: number[];
  /** Trees standing on the plot or its walkway (indexes in the tree list): the builders fell them first. */
  readonly trees: number[];
  /** Step 130: the growth bar (0..BUILD.growTicks[size] x 100) and the birth bar (0..BUILD.birthFull). */
  growT: number;
  birthT: number;
  /** Logs on their way to the site (counted each tick). */
  incoming: number;
  /** Step 12b: health still to be mended from logs already worked into a repair. */
  mend: number;
}

/** A changed block of height points on one face (inclusive), for the renderer to rebuild. */
export interface TerrainEdit {
  readonly face: number;
  readonly i0: number;
  readonly j0: number;
  readonly i1: number;
  readonly j1: number;
}

export type BuildingCommand =
  /** Places a Hut plot (step 10a: or a lodge's, by type). Debug: size, progress and health start it part-built, grown or damaged. */
  | { readonly kind: 'place'; readonly face: number; readonly i: number; readonly j: number; readonly facing: number; readonly size?: number; readonly progress?: number; readonly health?: number; readonly type?: number }
  /** Adds build progress (debug; Kin will do this). */
  | { readonly kind: 'advance'; readonly id: number; readonly amount: number }
  /** Starts growing a finished Hut to the next size. */
  | { readonly kind: 'grow'; readonly id: number }
  /** One step of damage. */
  | { readonly kind: 'damage'; readonly id: number }
  /** Sets it on fire. */
  | { readonly kind: 'burn'; readonly id: number }
  /** Step 11a: loses amount of HEALTH_FULL (fighting); a fire lowered by amount (Kin putting it out). */
  | { readonly kind: 'hurt'; readonly id: number; readonly amount: number }
  | { readonly kind: 'douse'; readonly id: number; readonly amount: number }
  /** The Spell Workshop: back to full health with no fire (a finished building only). */
  | { readonly kind: 'restore'; readonly id: number }
  /** Step 47 (Level Ground): the ground under it moved: its plot is flattened again at levelCm (it rides along). */
  | { readonly kind: 'relevel'; readonly id: number; readonly levelCm: number }
  /** Debug (the building viewer): takes the record away at once; the levelled plot stays. */
  | { readonly kind: 'remove'; readonly id: number };

/** Why a plot can't go somewhere ('ok' if it can). */
export type PlaceResult = 'ok' | 'circle' | 'area' | 'edge' | 'water' | 'steep' | 'level' | 'tree' | 'boulder' | 'occupied' | 'walkway' | 'facing' | 'shore' | 'shallow' | 'cliff';

const N = GRID_N;
/** Diagonal footprint for facing +i +j: cells (x, y) relative to the point, rows of two stepping up the diagonal. */
const DIAG = [-2, -2, -1, -2, -1, -1, 0, -1, -1, 0, 0, 0, 0, 1, 1, 1];
const cellKey = (i: number, j: number): number => j * N + i;

/** Footprint cells (i, j pairs) of a Hut placed on grid point (i, j) facing `facing`. */
export function hutCells(i: number, j: number, facing: number): number[] {
  const out: number[] = [];
  const [dx, dy] = FACING_DIRS[facing & 7];
  if (dx === 0 || dy === 0) {
    // Straight: 4 cells along the door axis, 2 across, centred on the point.
    const ax = dx !== 0;
    for (let a = -2; a < 2; a++)
      for (let b = -1; b < 1; b++) {
        if (ax) out.push(i + a, j + b);
        else out.push(i + b, j + a);
      }
  } else {
    // Diagonal: a two-cell-wide staircase along the diagonal, its middle on the point. The shape for +i +j,
    // mirrored for the other three diagonals (cell x -> -1 - x about the point).
    for (let k = 0; k < DIAG.length; k += 2) {
      const x = dx > 0 ? DIAG[k] : -1 - DIAG[k];
      const y = dy > 0 ? DIAG[k + 1] : -1 - DIAG[k + 1];
      out.push(i + x, j + y);
    }
  }
  return out;
}

/** The corner points (i, j pairs, each once) of a set of cells. */
function cornerPoints(cells: readonly number[]): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (let k = 0; k < cells.length; k += 2)
    for (let b = 0; b <= 1; b++)
      for (let a = 0; a <= 1; a++) {
        const pi = cells[k] + a, pj = cells[k + 1] + b;
        const key = pj * (N + 1) + pi;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(pi, pj);
      }
  return out;
}

/** Points or cells (i, j pairs) next to (8 neighbours) but not in a set; `limit` is the index range 0..limit. */
function ringOf(pairs: readonly number[], limit: number): number[] {
  const inSet = new Set<number>();
  for (let k = 0; k < pairs.length; k += 2) inSet.add(pairs[k + 1] * (limit + 1) + pairs[k]);
  const seen = new Set<number>();
  const out: number[] = [];
  for (let k = 0; k < pairs.length; k += 2)
    for (let b = -1; b <= 1; b++)
      for (let a = -1; a <= 1; a++) {
        const x = pairs[k] + a, y = pairs[k + 1] + b;
        if (x < 0 || y < 0 || x > limit || y > limit) continue;
        const key = y * (limit + 1) + x;
        if (inSet.has(key) || seen.has(key)) continue;
        seen.add(key);
        out.push(x, y);
      }
  return out;
}

/** Lower median of integers. */
function median(v: number[]): number {
  const s = v.slice().sort((a, b) => a - b);
  return s[(s.length - 1) >> 1];
}

/** Every building on the planet, plus the occupancy maps the placement rules use. */
export class Buildings {
  readonly list: Building[] = [];
  /** Per face, N x N: building id + 1 on each footprint cell (0 = free). */
  private readonly occupied: Int32Array[];
  /** Per face, N x N: 1 where a trunk stands, 2 where a boulder stands. */
  private readonly blocked: Uint8Array[];
  /**
   * Per face, (N+1)^2: 1 on every point a plot levelled flat. Kept after a Hut is destroyed (the levelled plot
   * remains); the renderer keeps its drawn ground flat there.
   */
  readonly plotPoints: Uint8Array[];
  /** Height changes not yet picked up by the renderer (it reads and clears them). */
  readonly edits: TerrainEdit[] = [];
  /** Bumped on every change the renderer should redraw (place, progress, damage, fire...). */
  version = 0;
  /** Bumped only when a plot is placed or a record removed (the renderer then redoes the ground there). */
  layoutVersion = 0;
  /** Step 9b: bumped when a building's state or size changes (finished, growing, destroyed): doors, homes, obstacles. */
  stateVersion = 0;
  /** Step 9b: bumped when a levelling step moves the ground (the renderer redoes the ground, not too often). */
  groundVersion = 0;
  private nextId = 1;

  /** Step 62: the cells within `r` cells of grid point (face, i, j) count as a boulder (an ancient site stands there). */
  blockStone(face: number, i: number, j: number, r: number): void {
    for (let cj = j - r; cj < j + r; cj++)
      for (let ci = i - r; ci < i + r; ci++) if (ci >= 0 && cj >= 0 && ci < N && cj < N) this.blocked[face][cellKey(ci, cj)] = 2;
  }

  /** Step 204: a boulder taken away: its cell no longer blocks building. */
  clearStone(face: number, i: number, j: number): void {
    if (this.blocked[face][cellKey(i, j)] === 2) this.blocked[face][cellKey(i, j)] = 0;
  }

  constructor(private readonly terrain: Terrain, trees: TreeList, boulders: BoulderList) {
    this.occupied = Array.from({ length: 6 }, () => new Int32Array(N * N));
    this.blocked = Array.from({ length: 6 }, () => new Uint8Array(N * N));
    this.plotPoints = Array.from({ length: 6 }, () => new Uint8Array((N + 1) * (N + 1)));
    for (let k = 0; k < trees.count; k++) this.blocked[trees.face[k]][cellKey(trees.i[k], trees.j[k])] = 1;
    for (let k = 0; k < boulders.count; k++) {
      this.blocked[boulders.face[k]][cellKey(boulders.i[k], boulders.j[k])] = 2;
      // Step 64h: a Sky Arch's foot is about 9 m thick: nothing is built over it.
      if (boulders.kind[k] === KIND_ARCH || boulders.kind[k] === KIND_OLD_GIANT) this.blockStone(boulders.face[k], boulders.i[k], boulders.j[k], 2);
    }
  }

  byId(id: number): Building | undefined {
    for (const b of this.list) if (b.id === id) return b;
    return undefined;
  }

  /** Whether a Hut plot (step 10a: or a lodge's) can go on grid point (i, j) of `face`, and the level it would get. Read-only. */
  check(face: number, i: number, j: number, facing: number, allowTrees = false, type = HUT): { result: PlaceResult; levelCm: number; cells: number[] } {
    if (!(facing >= 0 && facing < 8) || facing !== (facing | 0)) return { result: 'facing', levelCm: 0, cells: [] };
    if (face < 0 || face > 5) return { result: 'edge', levelCm: 0, cells: [] };
    if (!isPlotType(type)) return { result: 'area', levelCm: 0, cells: [] };
    if (type === DOCK) return this.checkDock(face, i, j, facing, allowTrees);
    return this.checkCells(face, typeCells(type, i, j, facing), allowTrees);
  }

  /**
   * Step 16a: whether a Dock can go on grid point (i, j) facing `facing` (straight facings only). Its plot runs 4 cells
   * along the facing, 2 across, the point in its middle: the two rows of points behind the middle row are its shore half
   * (levelled like any plot, at least minHeightCm up, trees felled), the middle row is the water's edge (left as it is),
   * the row in front is in the water (below DOCK_RULES.wetCm) and the tip row deep enough to float a canoe (below
   * DOCK_RULES.tipCm). The walkway ring is kept round the shore half only. Read-only.
   */
  checkDock(face: number, i: number, j: number, facing: number, allowTrees = false): { result: PlaceResult; levelCm: number; cells: number[] } {
    const cells = dockCells(i, j, facing);
    const fail = (result: PlaceResult): { result: PlaceResult; levelCm: number; cells: number[] } => ({ result, levelCm: 0, cells });
    if (facing & 1) return fail('facing');
    if (face < 0 || face > 5) return fail('edge');
    const pts = cornerPoints(cells);
    const m = BUILDING_RULES.edgeMargin;
    for (let k = 0; k < pts.length; k++) if (pts[k] < m || pts[k] > N - m) return fail('edge');
    const hs = this.terrain.heights[face];
    const [dx, dy] = FACING_DIRS[facing];
    // Rows by distance along the facing from the middle row: -2, -1 shore; 0 the edge; 1 wet; 2 the tip.
    const row = (pi: number, pj: number): number => (pi - i) * dx + (pj - j) * dy;
    const land: number[] = [];
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < pts.length; k += 2) {
      const h = hs[pointIndex(pts[k], pts[k + 1])];
      const r = row(pts[k], pts[k + 1]);
      if (r < 0) {
        if (h < DOCK_RULES.dryCm) return fail('water');
        if (h > DOCK_RULES.highCm) return fail('cliff');
        land.push(h);
        if (h < lo) lo = h;
        if (h > hi) hi = h;
      } else if (r === 1 && h >= DOCK_RULES.wetCm) return fail('shore');
      else if (r === 2 && h >= DOCK_RULES.tipCm) return fail('shallow');
    }
    if (hi - lo > BUILDING_RULES.maxRangeCm) return fail('steep');
    // A low beach is built up to the usual dry level (the Kin raise it like any plot).
    const level = Math.max(BUILDING_RULES.minHeightCm, median(land));
    for (const h of land) if (Math.abs(h - level) > BUILDING_RULES.maxLevelChangeCm) return fail('level');
    const occ = this.occupied[face], blk = this.blocked[face];
    const shore = cells.slice(0, 8);
    for (let k = 0; k < cells.length; k += 2) {
      const c = cellKey(cells[k], cells[k + 1]);
      if (occ[c]) return fail('occupied');
      if (blk[c] === 1 && !allowTrees) return fail('tree');
      if (blk[c] === 2) return fail('boulder');
    }
    const ringCells = ringOf(shore, N - 1);
    const inPlot = new Set<number>();
    for (let k = 0; k < cells.length; k += 2) inPlot.add(cellKey(cells[k], cells[k + 1]));
    for (let k = 0; k < ringCells.length; k += 2) {
      const c = cellKey(ringCells[k], ringCells[k + 1]);
      if (inPlot.has(c)) continue;
      if (occ[c]) return fail('walkway');
      if (blk[c] === 2) return fail('boulder');
      if (blk[c] === 1 && !allowTrees) return fail('tree');
    }
    return { result: 'ok', levelCm: level, cells };
  }

  /** Whether a footprint (cells as i, j pairs) can be levelled and built on. Read-only. */
  checkCells(face: number, cells: number[], allowTrees = false): { result: PlaceResult; levelCm: number; cells: number[] } {
    const fail = (result: PlaceResult, c: number[] = []): { result: PlaceResult; levelCm: number; cells: number[] } => ({ result, levelCm: 0, cells: c });
    if (face < 0 || face > 5) return fail('edge');
    const pts = cornerPoints(cells);
    const m = BUILDING_RULES.edgeMargin;
    for (let k = 0; k < pts.length; k++) if (pts[k] < m || pts[k] > N - m) return fail('edge', cells);
    const ring = ringOf(pts, N);
    const hs = this.terrain.heights[face];
    let lo = Infinity, hi = -Infinity;
    const fh: number[] = [];
    for (let k = 0; k < pts.length; k += 2) {
      const h = hs[pointIndex(pts[k], pts[k + 1])];
      fh.push(h);
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
    for (let k = 0; k < ring.length; k += 2) if (hs[pointIndex(ring[k], ring[k + 1])] < BUILDING_RULES.minHeightCm) return fail('water', cells);
    if (lo < BUILDING_RULES.minHeightCm) return fail('water', cells);
    // Step 65: not in a hill lake or on its wet shore.
    const lake = this.terrain.lakes.level[face];
    for (let k = 0; k < pts.length; k += 2) if (lake[pointIndex(pts[k], pts[k + 1])]) return fail('water', cells);
    for (let k = 0; k < ring.length; k += 2) if (lake[pointIndex(ring[k], ring[k + 1])]) return fail('water', cells);
    if (hi - lo > BUILDING_RULES.maxRangeCm) return fail('steep', cells);
    const level = median(fh);
    for (const h of fh) if (Math.abs(h - level) > BUILDING_RULES.maxLevelChangeCm) return fail('level', cells);
    const occ = this.occupied[face];
    const blk = this.blocked[face];
    for (let k = 0; k < cells.length; k += 2) {
      const c = cellKey(cells[k], cells[k + 1]);
      if (occ[c]) return fail('occupied', cells);
      if (blk[c] === 1 && !allowTrees) return fail('tree', cells);
      if (blk[c] === 2) return fail('boulder', cells);
    }
    const ringCells = ringOf(cells, N - 1);
    for (let k = 0; k < ringCells.length; k += 2) {
      const c = cellKey(ringCells[k], ringCells[k + 1]);
      if (occ[c]) return fail('walkway', cells);
      // A boulder next to the plot reaches into it (they are up to 3.5 m across), and the ring's ground is
      // half-levelled, which would leave a trunk floating or buried.
      if (blk[c] === 2) return fail('boulder', cells);
      if (blk[c] === 1 && !allowTrees) return fail('tree', cells);
    }
    return { result: 'ok', levelCm: level, cells };
  }

  /** Places a plot (levels the ground). Returns the new building, or the reason it can't go there. */
  place(cmd: Extract<BuildingCommand, { kind: 'place' }>): Building | PlaceResult {
    const { face, i, j, facing } = cmd;
    const type = cmd.type ?? HUT;
    const c = this.check(face, i, j, facing, false, type);
    if (c.result !== 'ok') return c.result;
    return this.build(type, cmd, c);
  }

  /**
   * Step 9b: a Hut plot the Kin will build: the plot is reserved now; trees on it are felled and the ground levelled by
   * the builders (levelSite) before the footings go in. Returns the building or the reason it can't go there.
   */
  placeSite(face: number, i: number, j: number, facing: number, village: number, type = HUT): Building | PlaceResult {
    const c = this.check(face, i, j, facing, true, type);
    if (c.result !== 'ok') return c.result;
    const b = this.build(type, { face, i, j, facing }, c, true);
    b.village = village;
    b.kin = 1;
    b.woodNeed = woodNeedOf(type, 0);
    b.levelNeed = isLodge(type) ? BUILD.lodgeLevelWork[type - LODGE_SHIELD] : type === TOWER ? BUILD.towerLevelWork : isYard(type) ? BUILD.yardLevelWork : type === STOREHOUSE ? BUILD.storeLevelWork : type === CAMPFIRE ? BUILD.campfireLevelWork : type === CIRCLE ? BUILD.circleLevelWork : BUILD.levelWork;
    return b;
  }

  /** Cells (i, j pairs) of a footprint and its walkway ring that hold a tree (its trunk's cell). */
  treeCells(face: number, cells: readonly number[]): number[] {
    const out: number[] = [];
    const blk = this.blocked[face];
    for (const list of [cells, ringOf(cells, N - 1)])
      for (let k = 0; k < list.length; k += 2) if (blk[cellKey(list[k], list[k + 1])] === 1) out.push(list[k], list[k + 1]);
    return out;
  }

  /** Step 9b: a felled tree's stump is dug out: its cell no longer blocks building. */
  clearTreeCell(face: number, i: number, j: number): void {
    const c = cellKey(i, j);
    if (this.blocked[face][c] === 1) this.blocked[face][c] = 0;
  }

  /**
   * Step 9b: one levelling step of a Kin-built plot (step 1..levelSteps): its points move that far from where they were
   * to where they go. The last step marks the plot's points level (the renderer keeps them flat).
   */
  levelSite(b: Building, step: number): void {
    const n = BUILD.levelSteps;
    const pts = b.levelPts;
    if (!pts.length) return;
    let i0 = N, j0 = N, i1 = 0, j1 = 0;
    for (let k = 0; k < pts.length; k += 4) {
      const pi = pts[k], pj = pts[k + 1], h0 = pts[k + 2], h1 = pts[k + 3];
      this.terrain.setHeight({ face: b.face, i: pi, j: pj }, h0 + Math.trunc(((h1 - h0) * step) / n));
      i0 = Math.min(i0, pi); j0 = Math.min(j0, pj); i1 = Math.max(i1, pi); j1 = Math.max(j1, pj);
    }
    b.levelStep = step;
    if (step >= n) {
      const plot = this.plotPoints[b.face];
      const cp = b.type === DOCK ? dockShorePoints(b.cells) : cornerPoints(b.cells);
      for (let k = 0; k < cp.length; k += 2) plot[pointIndex(cp[k], cp[k + 1])] = 1;
      b.levelPts = [];
    }
    this.edits.push({ face: b.face, i0, j0, i1, j1 });
    this.groundVersion++;
    this.version++;
  }

  /** Step 9b: the logs through stage s (1..4) of a size (step 10a: of a building type; a lodge has one size). */
  static stageWoodTo(size: number, s: number, type = HUT): number {
    const w = stageWoodRow(type, size);
    let n = 0;
    for (let k = 0; k < s && k < 4; k++) n += w[k];
    return n;
  }

  /** Step 9b: stage s's wood is used (taken from the site's logs if they are there): true when it can be worked. */
  private stageReady(b: Building, s: number): boolean {
    const need = Buildings.stageWoodTo(b.size, s, b.type) - b.woodUsed;
    if (need <= 0) return true;
    if (b.siteWood < need) return false;
    b.siteWood -= need;
    b.woodUsed += need;
    this.version++;
    return true;
  }

  /**
   * Step 9b: whether the stage being worked has its wood (used, or lying on the site), without using any. Step 12b:
   * a site held at the end of a stage (workSite stops it one short of the next) needs the next stage's wood too, or
   * its builders would stand "building" there for ever and never go for wood.
   */
  woodReady(b: Building): boolean {
    let s = Math.max(1, stageOf(b.progress));
    if (s < 4 && b.progress >= STAGE_STARTS[s + 1] - 1) s++;
    return Buildings.stageWoodTo(b.size, s, b.type) - b.woodUsed <= b.siteWood;
  }

  /**
   * Step 9b: a tick of building by `crew` builders at it. Each stage needs its share of the wood on site before it is
   * worked. Returns false when it waits for wood (or is done).
   */
  workSite(b: Building, crew: number): boolean {
    if (b.progress >= PROGRESS_FULL || b.state === DESTROYED || crew <= 0) return false;
    let s = Math.max(1, stageOf(b.progress));
    if (!this.stageReady(b, s)) return false;
    const total = (isLodge(b.type) ? BUILD.lodgeWorkTicks[b.type - LODGE_SHIELD] : b.type === TOWER ? BUILD.towerWorkTicks : isYard(b.type) ? BUILD.yardWorkTicks : b.type === STOREHOUSE ? BUILD.storeWorkTicks : b.type === CAMPFIRE ? BUILD.campfireWorkTicks : b.type === CIRCLE ? BUILD.circleWorkTicks : BUILD.workTicks[b.size]) * 100;
    b.work += BUILD.crewRate[Math.min(crew, BUILD.crewRate.length - 1)];
    let p = Math.min(PROGRESS_FULL, Math.max(1, Math.trunc((b.work * PROGRESS_FULL) / total)));
    while (s < 4 && p >= STAGE_STARTS[s + 1]) {
      if (!this.stageReady(b, s + 1)) {
        p = STAGE_STARTS[s + 1] - 1;
        b.work = Math.trunc((p * total) / PROGRESS_FULL);
        break;
      }
      s++;
    }
    const was = b.state, before = b.progress;
    b.progress = p;
    if (p >= PROGRESS_FULL) {
      b.fromSize = -1;
      b.state = b.health < HEALTH_FULL ? DAMAGED : FINISHED;
    } else b.state = BUILDING;
    if (b.state !== was) this.stateVersion++;
    if (p !== before) this.version++;
    // Held at a stage's end for want of its wood.
    return p > before || p < STAGE_STARTS[s + 1] - 1 || s >= 4;
  }

  /** Step 9b: a finished Hut starts growing to the next size, built by Kin (wood and work as for a new Hut). */
  startGrowth(b: Building): boolean {
    if (b.type !== HUT || b.progress < PROGRESS_FULL || b.size >= SIZE_LARGE || b.fire > 0 || b.state === DESTROYED) return false;
    b.fromSize = b.size;
    b.size++;
    b.progress = 0;
    b.state = BUILDING;
    b.kin = 1;
    b.woodNeed = BUILD.hutWood[b.size];
    b.woodUsed = 0;
    b.siteWood = 0;
    b.work = 0;
    this.version++;
    this.stateVersion++;
    return true;
  }

  /**
   * Step 9b: a plot or unfinished Hut is cancelled. A new one's record goes (its levelled ground stays); a growing Hut
   * goes back to the size it was. Returns the logs delivered to it (on site and in its stages), to be carried back.
   */
  cancelSite(b: Building): number {
    const logs = b.siteWood + b.woodUsed;
    b.siteWood = b.woodUsed = 0;
    if (b.fromSize >= 0) {
      b.size = b.fromSize;
      b.fromSize = -1;
      b.progress = PROGRESS_FULL;
      b.state = b.health < HEALTH_FULL ? DAMAGED : FINISHED;
      b.work = 0;
      b.woodNeed = 0;
      this.version++;
      this.stateVersion++;
    } else this.removeRecord(b);
    return logs;
  }

  private build(type: number, cmd: Omit<Extract<BuildingCommand, { kind: 'place' }>, 'kind'>, c: { levelCm: number; cells: number[] }, deferLevel = false): Building {
    const { face, i, j, facing } = cmd;
    const id = this.nextId++;
    let sx = 0, sy = 0;
    for (let k = 0; k < c.cells.length; k += 2) {
      sx += 2 * c.cells[k] + 1;
      sy += 2 * c.cells[k + 1] + 1;
      this.occupied[face][cellKey(c.cells[k], c.cells[k + 1])] = id;
    }
    const count = c.cells.length / 2;
    const levelPts = deferLevel ? this.levelPlan(face, c.cells, c.levelCm, type, facing) : [];
    if (!deferLevel) this.level(face, c.cells, c.levelCm, type, facing);
    const size = isLodge(type) || type === TOWER || isYard(type) || type === STOREHOUSE ? 0 : clampInt(cmd.size ?? SIZE_SMALL, 0, 2);
    const progress = clampInt(cmd.progress ?? 0, 0, PROGRESS_FULL);
    const health = clampInt(cmd.health ?? HEALTH_FULL, 1, HEALTH_FULL);
    const b: Building = {
      id, type, face, i, j, facing,
      cells: c.cells,
      cx16: Math.floor((sx * 8) / count),
      cy16: Math.floor((sy * 8) / count),
      levelCm: c.levelCm,
      size,
      fromSize: size > 0 && progress < PROGRESS_FULL ? size - 1 : -1,
      state: progress >= PROGRESS_FULL ? (health < HEALTH_FULL ? DAMAGED : FINISHED) : progress > 0 ? BUILDING : PLOT,
      progress,
      health,
      fire: 0,
      destroyedTick: -1,
      village: -1, kin: 0, siteWood: 0, woodUsed: 0, woodNeed: 0, levelWork: 0, levelNeed: 0, levelStep: 0, work: 0,
      levelPts, trees: [], growT: 0, birthT: 0, incoming: 0, mend: 0,
    };
    this.list.push(b);
    this.version++;
    this.layoutVersion++;
    this.stateVersion++;
    return b;
  }

  /**
   * Step 9b: the points a plot will move when levelled (i, j, now, then): the corners to the level, the ring halfway.
   * Step 10a: the Shade lodge digs instead: its inner points go shadeDigCm below the level, the edge points on its door
   * side half that (the ramp down to its door).
   */
  private levelPlan(face: number, cells: readonly number[], level: number, type = HUT, facing = 0): number[] {
    const pts = type === DOCK ? dockShorePoints(cells) : cornerPoints(cells);
    const ring = ringOf(pts, N);
    const plot = this.plotPoints[face];
    const hs = this.terrain.heights[face];
    const out: number[] = [];
    for (let k = 0; k < pts.length; k += 2) out.push(pts[k], pts[k + 1], hs[pointIndex(pts[k], pts[k + 1])], level - (type === LODGE_SHADE ? shadeDig(cells, pts[k], pts[k + 1], facing) : 0));
    for (let k = 0; k < ring.length; k += 2) {
      const p = pointIndex(ring[k], ring[k + 1]);
      if (plot[p]) continue;
      out.push(ring[k], ring[k + 1], hs[p], Math.floor((hs[p] + level) / 2));
    }
    return out;
  }

  /**
   * Step 8: every village's Campfire and Spirit Circle, finished, on levelled plots. The Campfire goes on the village's
   * Campfire spot (two cells, about 6 m, from the centre; the first straight direction that fits), facing the centre,
   * with its dance ground (2 x 2 cells between it and the centre) kept free of Huts. The Spirit Circle goes 4-7 cells
   * out, clear of the Campfire and its dance ground by a walkway, its open side towards the centre.
   */
  placeVillageSites(villages: readonly { face: number; i: number; j: number }[]): void {
    for (const v of villages) {
      const f = v.face;
      let fire: Building | null = null;
      for (const ring of [2, 3]) {
        for (const facing of [4, 6, 0, 2]) {
          const [di, dj] = FACING_DIRS[facing];
          // The plot is ring cells out the other way from the facing (it faces back to the centre).
          const ci = v.i - di * ring, cj = v.j - dj * ring;
          const cells = squareCells(ci, cj, CAMPFIRE_CELLS);
          const dance = squareCells(ci + 2 * di, cj + 2 * dj, 2);
          if (this.checkCells(f, cells).result !== 'ok' || !this.free(f, dance)) continue;
          const c = this.checkCells(f, cells);
          fire = this.build(CAMPFIRE, { face: f, i: ci, j: cj, facing, progress: PROGRESS_FULL }, c);
          for (let k = 0; k < dance.length; k += 2) this.occupied[f][cellKey(dance[k], dance[k + 1])] = fire.id;
          break;
        }
        if (fire) break;
      }
      let done = false;
      for (let ring = 4; ring <= 7 && !done; ring++)
        for (let a = 0; a < 16 && !done; a++) {
          // Grid point about ring cells out along one of 16 directions (whole steps).
          const pi = v.i + Math.trunc((TURN16[a][0] * ring) / 2), pj = v.j + Math.trunc((TURN16[a][1] * ring) / 2);
          const cells = squareCells(pi, pj, CIRCLE_CELLS);
          const c = this.checkCells(f, cells);
          if (c.result !== 'ok') continue;
          // Facing: the nearest of the eight directions back towards the centre.
          const facing = nearestFacing(v.i - pi, v.j - pj);
          this.build(CIRCLE, { face: f, i: pi, j: pj, facing, progress: PROGRESS_FULL }, c);
          done = true;
        }
      // Step 9a: the woodpile, 3-6 cells out, clear of the Campfire, its dance ground and the Circle by a walkway, on a
      // straight facing back to the centre (its two cells side by side across that facing).
      done = false;
      for (let ring = 3; ring <= 6 && !done; ring++)
        for (let a = 0; a < 16 && !done; a++) {
          const pi = v.i + Math.trunc((TURN16[a][0] * ring) / 2), pj = v.j + Math.trunc((TURN16[a][1] * ring) / 2);
          const facing = nearestFacing(v.i - pi, v.j - pj);
          if (facing & 1) continue;
          const cells = woodpileCells(pi, pj, facing);
          const c = this.checkCells(f, cells);
          if (c.result !== 'ok') continue;
          this.build(WOODPILE, { face: f, i: pi, j: pj, facing, progress: PROGRESS_FULL }, c);
          done = true;
        }
    }
  }

  /** Step 16a: whether a building's plot takes cell (i, j) of a face (off the face: false). */
  occupiedAt(face: number, i: number, j: number): boolean {
    if (i < 0 || j < 0 || i >= N || j >= N) return false;
    return !!this.occupied[face][cellKey(i, j)];
  }

  /** True if no cell of the list is taken, blocked or off the face. */
  private free(face: number, cells: readonly number[]): boolean {
    for (let k = 0; k < cells.length; k += 2) {
      const i = cells[k], j = cells[k + 1];
      if (i < 1 || j < 1 || i > N - 2 || j > N - 2) return false;
      if (this.occupied[face][cellKey(i, j)] || this.blocked[face][cellKey(i, j)]) return false;
    }
    return true;
  }

  /** Flattens the footprint's points to `level`; the ring gets half the change (points of other plots are kept). */
  private level(face: number, cells: readonly number[], level: number, type = HUT, facing = 0): void {
    const pts = type === DOCK ? dockShorePoints(cells) : cornerPoints(cells);
    const ring = ringOf(pts, N);
    const plot = this.plotPoints[face];
    let i0 = N, j0 = N, i1 = 0, j1 = 0;
    const touch = (pi: number, pj: number): void => {
      i0 = Math.min(i0, pi); j0 = Math.min(j0, pj); i1 = Math.max(i1, pi); j1 = Math.max(j1, pj);
    };
    for (let k = 0; k < pts.length; k += 2) {
      // Step 10a: a Shade lodge placed at once (debug, the viewer) is dug at once too.
      this.terrain.setHeight({ face, i: pts[k], j: pts[k + 1] }, level - (type === LODGE_SHADE ? shadeDig(cells, pts[k], pts[k + 1], facing) : 0));
      plot[pointIndex(pts[k], pts[k + 1])] = 1;
      touch(pts[k], pts[k + 1]);
    }
    const hs = this.terrain.heights[face];
    for (let k = 0; k < ring.length; k += 2) {
      const p = pointIndex(ring[k], ring[k + 1]);
      if (plot[p]) continue;
      this.terrain.setHeight({ face, i: ring[k], j: ring[k + 1] }, Math.floor((hs[p] + level) / 2));
      touch(ring[k], ring[k + 1]);
    }
    this.edits.push({ face, i0, j0, i1, j1 });
  }

  /** Applies one command (unknown ids are ignored). */
  apply(cmd: BuildingCommand): void {
    if (cmd.kind === 'place') {
      this.place(cmd);
      return;
    }
    const b = this.byId(cmd.id);
    if (b && cmd.kind === 'remove') {
      this.removeRecord(b);
      return;
    }
    // Step 11a: fighting hurts the Campfire and the Spirit Circle too (never the woodpile); only Kin-built ones burn.
    if (!b || b.state === DESTROYED || (!isKinMade(b) && !((cmd.kind === 'hurt' || cmd.kind === 'restore') && b.type !== WOODPILE))) return;
    switch (cmd.kind) {
      case 'advance': {
        const amount = clampInt(cmd.amount, 0, PROGRESS_FULL);
        if (amount === 0 || b.progress >= PROGRESS_FULL) return;
        b.progress = Math.min(PROGRESS_FULL, b.progress + amount);
        const was = b.state;
        if (b.progress >= PROGRESS_FULL) {
          b.fromSize = -1;
          b.state = b.health < HEALTH_FULL ? DAMAGED : FINISHED;
        } else b.state = BUILDING;
        if (b.state !== was) this.stateVersion++;
        break;
      }
      case 'grow':
        if (b.type !== HUT || b.progress < PROGRESS_FULL || b.size >= SIZE_LARGE || b.fire > 0) return;
        b.fromSize = b.size;
        b.size++;
        b.progress = 0;
        b.state = BUILDING;
        b.kin = 0;
        this.stateVersion++;
        break;
      case 'damage':
        b.health = Math.max(0, b.health - BUILDING_RULES.damageStep);
        if (b.health === 0) this.destroy(b);
        else if (b.state === FINISHED) b.state = DAMAGED;
        this.stateVersion++;
        break;
      case 'burn':
        if (b.fire === 0) b.fire = 1;
        if (b.state === FINISHED) b.state = DAMAGED;
        break;
      case 'hurt': {
        const amount = clampInt(cmd.amount, 0, HEALTH_FULL);
        if (amount === 0 || b.state === DESTROYED) return;
        b.health = Math.max(0, b.health - amount);
        if (b.health === 0) this.destroy(b);
        else if (b.state === FINISHED) b.state = DAMAGED;
        this.stateVersion++;
        break;
      }
      case 'relevel': {
        const lv = clampInt(cmd.levelCm, -100_000, 100_000);
        if (b.state === DESTROYED || lv === b.levelCm) return;
        (b as { levelCm: number }).levelCm = lv;
        this.level(b.face, b.cells, lv, b.type, b.facing);
        break;
      }
      case 'douse':
        if (b.fire === 0 || b.state === DESTROYED) return;
        b.fire = Math.max(0, b.fire - clampInt(cmd.amount, 0, 1000));
        break;
      case 'restore':
        if (b.progress < PROGRESS_FULL) return;
        b.health = HEALTH_FULL;
        b.fire = 0;
        if (b.state === DAMAGED) b.state = FINISHED;
        this.stateVersion++;
        break;
    }
    this.version++;
  }

  /** Step 193: a match has only its own tribes: what placeVillageSites put up in the other villages goes. */
  clearSites(playing: readonly number[], villageOf: (b: Building) => number): void {
    for (const b of this.list.filter((x) => !isKinMade(x) && !playing.includes(villageOf(x)))) this.removeRecord(b);
  }

  private removeRecord(b: Building): void {
    const occ = this.occupied[b.face];
    for (let c = 0; c < b.cells.length; c += 2) occ[cellKey(b.cells[c], b.cells[c + 1])] = 0;
    this.list.splice(this.list.indexOf(b), 1);
    this.version++;
    this.layoutVersion++;
    this.stateVersion++;
  }

  private destroy(b: Building): void {
    this.stateVersion++;
    b.state = DESTROYED;
    b.health = 0;
    b.destroyedTick = this.tick;
  }

  /** The current tick (set by World.step before commands and updates run). */
  tick = 0;

  /** One rules tick: fire spreads and burns; ruins fade and free their cells. */
  step(tick: number): void {
    this.tick = tick;
    const R = BUILDING_RULES;
    for (let k = this.list.length - 1; k >= 0; k--) {
      const b = this.list[k];
      if (b.fire > 0) {
        if (b.state === DESTROYED) b.fire = Math.max(0, b.fire - R.fireDecayPerTick);
        else {
          b.fire = Math.min(1000, b.fire + R.fireGrowPerTick);
          b.health = Math.max(0, b.health - 1 - Math.floor(b.fire / R.fireHealthDiv));
          if (b.health === 0) this.destroy(b);
        }
        this.version++;
      }
      if (b.state === DESTROYED && tick - b.destroyedTick >= R.ruinTicks) this.removeRecord(b);
    }
  }

  /** FNV-1a over every building's state. */
  checksum(): number {
    let h = 0x811c9dc5;
    const mix = (v: number): void => {
      h = Math.imul(h ^ (v | 0), 0x01000193);
    };
    mix(this.nextId);
    for (const b of this.list) {
      mix(b.id); mix(b.type); mix(b.face); mix(b.i); mix(b.j); mix(b.facing); mix(b.levelCm);
      mix(b.size); mix(b.fromSize); mix(b.state); mix(b.progress); mix(b.health); mix(b.fire); mix(b.destroyedTick);
      mix(b.village); mix(b.kin); mix(b.mend); mix(b.siteWood); mix(b.woodUsed); mix(b.woodNeed); mix(b.levelWork); mix(b.levelStep);
      mix(b.work); mix(b.trees.length); mix(b.growT); mix(b.birthT);
    }
    return h >>> 0;
  }
}

/**
 * Step 10a: how deep (cm) the Shade lodge's pit is at corner point (pi, pj) of its 3 x 3 cells: the four inner points
 * the full depth, the edge points next to them on the door side (or the corner point, facing a diagonal) half of it.
 */
export function shadeDig(cells: readonly number[], pi: number, pj: number, facing: number): number {
  // The footprint's middle in doubled grid units (cells are named by their low corner).
  let sx = 0, sy = 0;
  for (let k = 0; k < cells.length; k += 2) {
    sx += 2 * cells[k] + 1;
    sy += 2 * cells[k + 1] + 1;
  }
  const n = cells.length / 2;
  const ox = 2 * pi - Math.trunc(sx / n), oy = 2 * pj - Math.trunc(sy / n);
  // Step 50: on a small Hut's plot (its middle a grid point): the middle point and the one behind it are dug, the one in
  // front (the ramp) half; along the facing's line only.
  const [dx, dy] = FACING_DIRS[facing & 7];
  for (const [k, cm] of [[0, BUILD.shadeDigCm], [-1, BUILD.shadeDigCm], [1, BUILD.shadeDigCm >> 1]] as const)
    if (ox === 2 * k * dx && oy === 2 * k * dy) return cm;
  return 0;
}

/**
 * Step 16a: the Dock's 8 cells round grid point (i, j) facing a straight `facing`: the 4 shore cells first (the two rows
 * behind the point), then the 4 over the water (the two rows in front), each row's two cells side by side across it.
 */
export function dockCells(i: number, j: number, facing: number): number[] {
  const [dx, dy] = FACING_DIRS[facing & 6];
  const out: number[] = [];
  for (const a of [-2, -1, 0, 1])
    for (const b of [-1, 0]) {
      // Cell (low corner) a cells along the facing from the point, b across it.
      const along = dx !== 0 ? (dx > 0 ? a : -1 - a) : 0, alongJ = dy !== 0 ? (dy > 0 ? a : -1 - a) : 0;
      if (dx !== 0) out.push(i + along, j + b);
      else out.push(i + b, j + alongJ);
    }
  return out;
}

/** Step 16a: the Dock's shore points (levelled): the corners of its shore cells, without the water's edge row. */
export function dockShorePoints(cells: readonly number[]): number[] {
  const shore = cornerPoints(cells.slice(0, 8));
  const wet = new Set<number>();
  const w = cornerPoints(cells.slice(8));
  for (let k = 0; k < w.length; k += 2) wet.add(w[k + 1] * (N + 1) + w[k]);
  const out: number[] = [];
  for (let k = 0; k < shore.length; k += 2) if (!wet.has(shore[k + 1] * (N + 1) + shore[k])) out.push(shore[k], shore[k + 1]);
  return out;
}

/** Cells (i, j pairs) of an n x n square round grid point (i, j) (n even: the point is its middle; odd: a cell's). */
export function squareCells(i: number, j: number, n: number): number[] {
  const out: number[] = [];
  const lo = -(n >> 1);
  for (let b = lo; b < lo + n; b++) for (let a = lo; a < lo + n; a++) out.push(i + a, j + b);
  return out;
}

export const CAMPFIRE_CELLS = 2;

/** Step 9a: the woodpile's two cells, side by side across `facing`, touching grid point (i, j) (its middle). */
export function woodpileCells(i: number, j: number, facing: number): number[] {
  const [di] = FACING_DIRS[facing & 7];
  // Cells are named by their low corner; the pair runs across the facing.
  if (di !== 0) return [i - (di < 0 ? 1 : 0), j - 1, i - (di < 0 ? 1 : 0), j];
  const dj = FACING_DIRS[facing & 7][1];
  return [i - 1, j - (dj < 0 ? 1 : 0), i, j - (dj < 0 ? 1 : 0)];
}
export const CIRCLE_CELLS = 3;

/** 16 directions in doubled grid steps (x2), for searching round a point. */
const TURN16: readonly (readonly [number, number])[] = [
  [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [-1, 2], [-2, 2], [-2, 1], [-2, 0], [-2, -1], [-2, -2], [-1, -2], [0, -2], [1, -2], [2, -2], [2, -1],
];

/** The nearest of the eight facings to a grid direction (di, dj), integers only. */
export function nearestFacing(di: number, dj: number): number {
  let best = 0, bd = -Infinity;
  for (let f = 0; f < 8; f++) {
    const [x, y] = FACING_DIRS[f];
    // Cosine compare without a square root: (d . f) / |f|, |f| is 1 or sqrt 2 (compare squares, keeping the sign).
    const dp = di * x + dj * y;
    const l2 = x * x + y * y;
    const score = dp >= 0 ? (dp * dp * 2) / l2 : -(dp * dp * 2) / l2;
    if (score > bd) {
      bd = score;
      best = f;
    }
  }
  return best;
}

function clampInt(v: number, lo: number, hi: number): number {
  const x = v | 0;
  return x < lo ? lo : x > hi ? hi : x;
}

/** Stage index (0 plot .. 5 finished) of a progress value. */
export function stageOf(progress: number): number {
  let s = 0;
  for (let k = 1; k < STAGE_STARTS.length; k++) if (progress >= STAGE_STARTS[k]) s = k;
  return s;
}
