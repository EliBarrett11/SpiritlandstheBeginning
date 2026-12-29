/**
 * Step 219: what the player's tribe last saw. The fog of war had one rule for the picture: darker. Whatever stood or
 * changed under it was still drawn as it is now. This keeps the player's own record of the world instead: a thing out of
 * sight stays as it was when it was last in sight, and a thing never seen is not in it.
 *
 * It only reads the rules (the match, its saves and online play know nothing of it). It looks after every step of the
 * rules, so a saved match played forward, or an online one catching up, remembers what was seen on the way.
 *
 * Kept: the ground's heights and levelled plots, hill lakes, buildings (with the goods in them), trees, food groves,
 * goods on the ground, torches, lava, rock and mire. `world` is the rules' world with those in place of its own: for
 * drawing and for the mouse only, never for an order or a rule. People, herds, canoes, spells and fires move, so they
 * are simply not drawn out of sight (main.ts).
 */
import { BUILDING_RULES, DESTROYED, type Building, type Buildings, type TerrainEdit } from '../sim/buildings';
import { copiesOf, cubePos, pointIndex } from '../sim/cube';
import type { Food, Grove, Heap } from '../sim/food';
import type { Lake, LakeSet } from '../sim/lakes';
import { GRID_N } from '../sim/planetConstants';
import type { Terrain } from '../sim/terrain';
import type { TorchPost } from '../sim/torches';
import { T_FULL, type Woods } from '../sim/wood';
import type { World } from '../sim/world';

/** Records of what was seen, by id: the thing itself while it is in sight, a copy of it from then on. */
export class Remembered<T extends { readonly id: number }> {
  readonly list: T[] = [];
  private readonly shown = new Map<number, { t: T; now: boolean }>();

  /**
   * sees: in sight now. gone: whether the place of a thing that is no more can be seen. keep: takes the copy when it goes
   * out of sight. Returns whether the list changed (things added, dropped, or changed since they were last seen).
   */
  look(live: readonly T[], sees: (t: T) => boolean, copy: (t: T) => T, same: (a: T, b: T) => boolean = () => true, stale: (t: T) => boolean = () => false): boolean {
    let changed = false;
    const ids = new Set<number>();
    for (const t of live) {
      ids.add(t.id);
      const had = this.shown.get(t.id);
      if (sees(t)) {
        if (!had) changed = true;
        else if (!had.now && !same(had.t, t)) changed = true;
        if (!had || !had.now) this.shown.set(t.id, { t, now: true });
      } else if (had?.now) this.shown.set(t.id, { t: copy(t), now: false });
    }
    for (const [id, r] of this.shown)
      if ((!ids.has(id) && (r.now || sees(r.t))) || (!r.now && stale(r.t))) {
        this.shown.delete(id);
        changed = true;
      }
    this.list.length = 0;
    // (In the rules' order, what is no more last.)
    for (const t of live) {
      const r = this.shown.get(t.id);
      if (r) this.list.push(r.t);
    }
    for (const [id, r] of this.shown) if (!ids.has(id)) this.list.push(r.t);
    return changed;
  }

  /** In sight now (or your own). */
  now(id: number): boolean {
    return this.shown.get(id)?.now ?? false;
  }
}

interface Rect extends TerrainEdit {
  /** A land spell's (the sea's depth map has to follow it), not a plot's. */
  readonly spell: boolean;
  /** Whether it was out of sight when it was made. */
  late: boolean;
}

/** The lava, rock and mire the player has seen, as volcanic.ts reads them. */
export interface SeenGround {
  version: number;
  readonly rock: Uint8Array;
  readonly heat: Int16Array;
  readonly mire: Int32Array;
  readonly rockPts: number[];
  readonly mirePts: number[];
}

const N1 = GRID_N + 1;

export class LastSeen {
  /** The rules' world as the player knows it: for drawing and the mouse only. */
  readonly world: World;
  readonly terrain: Terrain;
  readonly food: Food;
  readonly lava: SeenGround;
  /** The boxes of ground land spells have changed, as they come to be seen (SpellView reads and clears it). */
  readonly spellEdits: TerrainEdit[] = [];
  /** Those of them seen only later: the sea's depth map has to be baked again there (main.ts reads and clears it). */
  readonly lateSea: TerrainEdit[] = [];
  /** Trees standing where the player has never looked (1). */
  readonly unknownTree: Uint8Array;
  /** Trees found since the drawing last looked: their numbers (main.ts reads and clears it). */
  readonly treeNews: number[] = [];
  readonly torches = new Remembered<TorchPost>();
  torchVersion = 0;

  private readonly rects = new Map<string, Rect>();
  private editsRead = 0;
  private readonly builtBox = new Remembered<Building>();
  private layout = 0;
  private layoutLive = -1;
  private readonly goods = new Map<number, { wood: number; food: number }>();
  private readonly heights: Int32Array[];
  private readonly plots: Uint8Array[];
  private readonly rampOf: Uint16Array;
  private readonly lakes: Lake[] = [];
  private readonly lakeLevel: Int32Array[];
  private readonly lakeOwner: Uint8Array[];
  private readonly wActive = new Set<number>();
  private readonly woods: { state: Uint8Array; logs: Uint8Array; since: Int32Array; uprooted: Uint8Array; fall: Int32Array; active: number[]; grown: number[] };
  private readonly spareTrees = new Set<number>();
  private readonly groveSeen: Grove[] = [];
  private readonly heapsSeen = new Remembered<Heap>();
  private foodVersion = 0;
  private sightAt = -1;
  /** Milliseconds its last look took. */
  ms = 0;

  constructor(private readonly live: World, private readonly tribe: number) {
    const T = live.terrain, B = live.buildings, W = live.woods, F = live.units.food, S = live.units.spells;
    this.heights = T.heights.map((h) => h.slice());
    this.plots = B.plotPoints.map((p) => p.slice());
    this.rampOf = S.rampOf.slice();
    this.lakeLevel = T.lakes.level.map((l) => l.slice());
    this.lakeOwner = T.lakes.owner.map((l) => l.slice());
    for (const l of T.lakes.list) this.lakes.push({ ...l, points: l.points.slice() });
    // A thing as the rules have it, with some of it replaced.
    const like = <O extends object>(o: O, own: { [K in keyof O]?: () => O[K] }): O => {
      const out = Object.create(o) as O;
      for (const k of Object.keys(own) as (keyof O)[]) Object.defineProperty(out, k, { get: own[k], enumerable: true });
      return out;
    };
    const lakes = like(T.lakes, { list: () => this.lakes, level: () => this.lakeLevel, owner: () => this.lakeOwner } as { [K in keyof LakeSet]?: () => LakeSet[K] });
    this.terrain = like(T, { heights: () => this.heights, lakes: () => lakes });
    const edits: TerrainEdit[] = [];
    this.plotEdits = edits;
    const byId = (id: number): Building | undefined => this.builtBox.list.find((b) => b.id === id);
    const buildings = like(B, { list: () => this.builtBox.list, plotPoints: () => this.plots, layoutVersion: () => this.layout, version: () => B.version + this.layout, edits: () => edits, byId: () => byId } as { [K in keyof Buildings]?: () => Buildings[K] });
    this.woods = { state: W.state.slice(), logs: W.logs.slice(), since: W.since.slice(), uprooted: W.uprooted.slice(), fall: W.fall.slice(), active: [], grown: [] };
    // What a building's stores hold: what the player last saw there.
    const pile = { get: (id: number): number | undefined => (this.builtBox.now(id) ? W.pile.get(id) : this.goods.get(id)?.wood) };
    const w = this.woods;
    const woods = like(W, { state: () => w.state, logs: () => w.logs, since: () => w.since, uprooted: () => w.uprooted, fall: () => w.fall, active: () => w.active, grown: () => w.grown, pile: () => pile as unknown as Map<number, number> } as { [K in keyof Woods]?: () => Woods[K] });
    const stored = (id: number): number => (this.builtBox.now(id) ? F.stored(id) : this.goods.get(id)?.food ?? 0);
    this.food = like(F, { groves: () => this.groveSeen, heaps: () => this.heapsSeen.list, version: () => this.foodVersion, stored: () => stored } as { [K in keyof Food]?: () => Food[K] });
    const spells = like(S, { rampOf: () => this.rampOf });
    const units = like(live.units, { food: () => this.food, spells: () => spells } as { [K in keyof World['units']]?: () => World['units'][K] });
    this.world = like(live, { terrain: () => this.terrain, buildings: () => buildings, woods: () => woods, units: () => units });
    this.lava = { version: 0, rock: new Uint8Array(S.rock.length), heat: new Int16Array(S.lava.heat.length), mire: new Int32Array(S.mire.length), rockPts: [], mirePts: [] };
    this.unknownTree = new Uint8Array(W.count);
    for (let t = 0; t < W.wildFrom; t++) this.unknownTree[t] = 1;
    // It looks after each step of the rules, whoever takes it.
    const step = live.step.bind(live);
    live.step = () => {
      step();
      this.look();
    };
    this.look();
  }

  private readonly plotEdits: TerrainEdit[];

  /** Whether the player sees a grid point now, or ever saw it. */
  sees(point: number): boolean {
    return this.live.vision.visible[this.tribe][point] === 1;
  }
  knows(point: number): boolean {
    return this.live.vision.explored[this.tribe][point] === 1;
  }

  /** Whether a building is in sight now, or the player's own. */
  building(b: Building): boolean {
    if (this.live.units.villageOfSite(b) % 4 === this.tribe) return true;
    const g = this.live.units.graph, c = b.cells;
    if (this.sees(g.at(b.face, b.i, b.j))) return true;
    for (let k = 0; k < c.length; k += 2) if (this.sees(g.at(b.face, c[k], c[k + 1])) || this.sees(g.at(b.face, c[k] + 1, c[k + 1] + 1))) return true;
    return false;
  }
  /** Whether a building of the record is as it is now (not as it was when last seen). */
  isNow(id: number): boolean {
    return this.builtBox.now(id);
  }

  /** After each step of the rules (and once at the start). */
  look(): void {
    const t0 = performance.now();
    this.readEdits();
    const v = this.live.vision.version[this.tribe], news = v !== this.sightAt;
    this.sightAt = v;
    const L = this.live.buildings.layoutVersion;
    if (news || L !== this.layoutLive) this.seeBuildings(L);
    if (news) {
      this.seeTrees();
      this.seeGround();
      this.seeLava();
      this.seeLakes();
      this.seeFood();
    }
    // Ground in sight that moved in this step.
    if (this.rects.size) this.seeRects();
    this.seeWoods();
    this.seeTorches();
    this.ms = performance.now() - t0;
  }

  /** The rules eased the ground as the match began (part of the land, not a change in it): taken over everywhere but where a hidden change waits. */
  takeGround(): void {
    const kept: [number[], number][] = [];
    for (const r of this.rects.values()) for (let j = r.j0; j <= r.j1; j++) for (let i = r.i0; i <= r.i1; i++) for (const c of copiesOf(cubePos(r.face, i, j))) kept.push([[c.face, pointIndex(c.i, c.j)], this.heights[c.face][pointIndex(c.i, c.j)]]);
    this.live.terrain.heights.forEach((h, f) => this.heights[f].set(h));
    for (const [[f, k], h] of kept) this.heights[f][k] = h;
  }

  // ---- the ground

  private readEdits(): void {
    const B = this.live.buildings.edits, S = this.live.units.spells.edits;
    for (; this.editsRead < B.length; this.editsRead++) this.wait(B[this.editsRead], false);
    for (const e of S) this.wait(e, true);
    S.length = 0;
  }

  private wait(e: TerrainEdit, spell: boolean): void {
    for (const [k, r] of this.rects) {
      if (r.face !== e.face || r.spell !== spell) continue;
      if (r.i0 <= e.i0 && r.j0 <= e.j0 && r.i1 >= e.i1 && r.j1 >= e.j1) return;
      if (e.i0 <= r.i0 && e.j0 <= r.j0 && e.i1 >= r.i1 && e.j1 >= r.j1) this.rects.delete(k);
    }
    this.rects.set(`${spell ? 's' : 'b'}${e.face},${e.i0},${e.j0},${e.i1},${e.j1}`, { face: e.face, i0: e.i0, j0: e.j0, i1: e.i1, j1: e.j1, spell, late: false });
  }

  /** A changed piece of ground is taken over whole as soon as some of it is seen (half a hill would be a wall in the fog). */
  private seeRects(): void {
    const g = this.live.units.graph.idOf, H = this.live.terrain.heights, P = this.live.buildings.plotPoints, ramp = this.live.units.spells.rampOf;
    for (const [key, r] of this.rects) {
      let seen = false;
      for (let j = r.j0; j <= r.j1 && !seen; j++) for (let i = r.i0; i <= r.i1 && !seen; i++) seen = this.sees(g[r.face][j * N1 + i]);
      if (!seen) {
        r.late = true;
        continue;
      }
      for (let j = r.j0; j <= r.j1; j++)
        for (let i = r.i0; i <= r.i1; i++) {
          const k = j * N1 + i, h = H[r.face][k];
          this.heights[r.face][k] = h;
          this.plots[r.face][k] = P[r.face][k];
          this.rampOf[g[r.face][k]] = ramp[g[r.face][k]];
          // (Points on a face's edge are kept once per face.)
          if (i === 0 || j === 0 || i === GRID_N || j === GRID_N) for (const c of copiesOf(cubePos(r.face, i, j))) {
            this.heights[c.face][pointIndex(c.i, c.j)] = h;
            this.plots[c.face][pointIndex(c.i, c.j)] = P[c.face][pointIndex(c.i, c.j)];
          }
        }
      this.rects.delete(key);
      const e = { face: r.face, i0: r.i0, j0: r.j0, i1: r.i1, j1: r.j1 };
      (r.spell ? this.spellEdits : this.plotEdits).push(e);
      if (r.spell && r.late) this.lateSea.push(e);
    }
  }

  /** Rising Paths are drawn from their own shape: known where they are seen. */
  private seeGround(): void {
    const S = this.live.units.spells;
    if (!S.ramps.length) return;
    const vis = this.live.vision.visible[this.tribe], from = S.rampOf;
    for (let p = 0; p < from.length; p++) if (vis[p]) this.rampOf[p] = from[p];
  }

  private seeLava(): void {
    const S = this.live.units.spells, L = this.lava;
    let changed = false;
    const at = (p: number, listed: number[], was: number, now: number): boolean => {
      if (was === now) return false;
      if (!listed.includes(p)) listed.push(p);
      return (changed = true);
    };
    for (const p of S.rockPts) {
      if (!this.sees(p)) continue;
      if (at(p, L.rockPts, L.rock[p], S.rock[p])) L.rock[p] = S.rock[p];
      if (at(p, L.rockPts, L.heat[p], S.lava.heat[p])) L.heat[p] = S.lava.heat[p];
    }
    for (const p of S.mirePts) if (this.sees(p) && at(p, L.mirePts, L.mire[p], S.mire[p])) L.mire[p] = S.mire[p];
    // (Mire that has dried up leaves the rules' list.)
    for (let k = L.mirePts.length - 1; k >= 0; k--) {
      const p = L.mirePts[k];
      if (!this.sees(p) || S.mirePts.includes(p)) continue;
      L.mire[p] = 0;
      L.mirePts.splice(k, 1);
      changed = true;
    }
    if (changed) L.version++;
  }

  private seeLakes(): void {
    const S = this.live.terrain.lakes, ids = this.live.units.graph.idOf;
    S.list.forEach((l, n) => {
      const had = this.lakes[n];
      if (had && had.level === l.level && had.points.length === l.points.length && had.lava === l.lava) return;
      const at = ids[l.face];
      if (!l.points.some((k) => this.sees(at[k])) && !had?.points.some((k) => this.sees(at[k]))) return;
      const lv = this.lakeLevel[l.face], ow = this.lakeOwner[l.face];
      if (had) for (const k of had.points) if (ow[k] === n + 1) lv[k] = ow[k] = 0;
      for (const k of l.points)
        if (S.owner[l.face][k] === n + 1) {
          lv[k] = S.level[l.face][k];
          ow[k] = n + 1;
        }
      this.lakes[n] = { ...l, points: l.points.slice() };
    });
  }

  // ---- what stands on it

  private seeBuildings(layoutLive: number): void {
    const F = this.live.units.food, W = this.live.woods, tick = this.live.tick;
    const changed = this.builtBox.look(this.live.buildings.list, (b) => this.building(b), (b) => {
      this.goods.set(b.id, { wood: W.pile.get(b.id) ?? 0, food: F.stored(b.id) });
      // (Its fire is not left burning in the fog.)
      return { ...b, fire: 0 };
    }, (a, b) => a.size === b.size && a.cells.length === b.cells.length, (b) => b.state === DESTROYED && tick - b.destroyedTick > BUILDING_RULES.ruinTicks);
    if (changed || layoutLive !== this.layoutLive) this.layout++;
    this.layoutLive = layoutLive;
  }

  private seeTrees(): void {
    const at = this.live.woods.point, exp = this.live.vision.explored[this.tribe], un = this.unknownTree;
    for (let t = 0; t < un.length; t++)
      if (un[t] && exp[at[t]]) {
        un[t] = 0;
        this.treeNews.push(t);
        // (The fallen giants lay there before the match began.)
        if (this.woods.state[t] !== T_FULL) this.addActive(t);
      }
    // Trees Wildwood grew: there once their place is seen.
    for (const t of this.spareTrees)
      if (this.sees(at[t])) {
        this.spareTrees.delete(t);
        this.woods.state[t] = this.live.woods.state[t];
        this.woods.logs[t] = this.live.woods.logs[t];
        this.woods.grown.push(t);
      }
  }

  private addActive(t: number): void {
    if (this.wActive.has(t)) return;
    this.wActive.add(t);
    this.woods.active.push(t);
  }

  private seeWoods(): void {
    const W = this.live.woods, w = this.woods, at = W.point;
    for (const t of W.grown) this.spareTrees.add(t);
    W.grown.length = 0;
    const take = (t: number): void => {
      w.state[t] = W.state[t];
      w.logs[t] = W.logs[t];
      w.since[t] = W.since[t];
      w.uprooted[t] = W.uprooted[t];
      for (let k = t * 3; k < t * 3 + 3; k++) w.fall[k] = W.fall[k];
    };
    for (const t of W.active)
      if (!this.spareTrees.has(t) && this.sees(at[t])) {
        // (Being chopped, but still standing.)
        if (W.state[t] === T_FULL && !this.wActive.has(t)) continue;
        take(t);
        this.addActive(t);
      }
    // Whole again (or no tree any more), and seen to be.
    for (let k = w.active.length - 1; k >= 0; k--) {
      const t = w.active[k];
      if (!this.sees(at[t])) continue;
      take(t);
      if (w.state[t] !== T_FULL) continue;
      w.active.splice(k, 1);
      this.wActive.delete(t);
    }
  }

  private seeFood(): void {
    const F = this.live.units.food;
    let changed = false;
    for (let k = 0; k < F.groves.length; k++) {
      const g = F.groves[k];
      let s = this.groveSeen[k];
      if (!s) {
        // Found: until then nothing is known of it (it is not drawn, not on the map).
        s = this.groveSeen[k] = Object.create(g, { food: { value: g.max, writable: true, enumerable: true }, bare: { value: false, writable: true, enumerable: true } }) as Grove;
        changed = true;
      }
      if (this.sees(g.point) && (s.food !== g.food || s.bare !== g.bare)) {
        s.food = g.food;
        s.bare = g.bare;
        changed = true;
      }
    }
    const was = this.heapsSeen.list.length;
    if (this.heapsSeen.look(F.heaps, (h) => this.sees(h.point), (h) => ({ ...h, logs: h.logs.slice() })) || was !== this.heapsSeen.list.length) changed = true;
    if (changed) this.foodVersion++;
  }

  private seeTorches(): void {
    const T = this.live.torches, ids = this.live.units.graph.idOf;
    if (this.torches.look(T.list, (t) => t.tribe === this.tribe || this.sees(ids[t.face][pointIndex(t.i, t.j)]), (t) => ({ ...t }))) this.torchVersion++;
  }
}
