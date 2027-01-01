import { WRATH_GIFT } from './matchOptions';
import { Rng } from './rng';
import { generateTerrain, type Terrain } from './terrain';
import { CLASSIC, type PlanetSettings } from './planetSettings';
import { addOldGiant, markGiants, plantTrees, treeChecksum, withSpares, WILD_SPARES, type TreeList } from './trees';
import { boulderChecksum, placeBoulders, type BoulderList } from './boulders';
import { placeBones, type BoneList } from './bones';
import { mistPoints, riverChecksum } from './rivers';
import { placeReeds, type ReedBeds } from './reeds';
import { FACE_POINTS } from './planetConstants';
import { blowholeChecksum, placeBlowholes, type BlowholeList } from './blowholes';
import { Buildings, type BuildingCommand } from './buildings';
import { Match } from './match';
import { Units, UNIT_COMMAND_KINDS, type UnitCommand } from './units';
import { DayClock } from './dayClock';
import { Vision, VISION, type Eye, type Glow } from './vision';
import { Night, NIGHT, nightSight } from './night';
import { CAMPFIRE, CIRCLE, DESTROYED, LODGE_SHADE, LODGE_SHIELD, PROGRESS_FULL, STOREHOUSE, isLookout } from './buildings';
import { ALIVE, CALLER, ROLE_KIN, ROLE_SHADE, ROLE_WANDERER, type Unit } from './units';
import { HOME_WAR } from './economy';
import { SCOUT } from './scouting';
import { DESERT_RULES, SINGING_DUNE } from './desert';
import { MIRE_RULES } from './mire';
import { SHORE_RULES } from './shore';
import { STONE_MARKS, STONE_RULES } from './highlands';
import { TABLE_ROCK } from './savanna';
import { emberCover } from './ember';
import { shoreCover } from './shoreMarks';
import { jungleCover, JUNGLE_RULES } from './jungle';
import { cubePos, pointIndex, spherifyInt } from './cube';
import { LAND, SPELL_CALL } from './spells';
import { PATH_BRAZIER, Torches } from './torches';
import { spellEyes } from './spellSight';
import { Wild } from './wild';
import { Weather } from './weather';

/** Step 8: sets the day clock (game seconds since midnight, and game seconds per tick; 0 stands still). */
export interface ClockCommand {
  readonly kind: 'clock';
  readonly s: number;
  readonly rate: number;
}

/** Every command the rules take. */
/** Step 15b: a match starts between these villages (who is out and who won is worked out from then on). */
export interface MatchCommand {
  readonly kind: 'startMatch';
  readonly villages: readonly number[];
  /** Step 43: each tribe's population limit for this match (BUILD.popCap when left out). */
  readonly popCap?: number;
  /** Step 80: wild men in the world (WILD_NONE .. WILD_MANY; none when left out). */
  readonly wild?: number;
  /** Step 100: the weather (WEATHER_OFF .. WEATHER_WILD; off when left out). Step 158: it changes how fast some spells charge. */
  readonly weather?: number;
  /** Step 144: food: groves in the land (1; none when left out). */
  readonly food?: number;
  /** Step 157: the dark shortens sight (1; no change when left out). */
  readonly night?: number;
  /** Step 298: the villages that make mana faster (WRATH_GIFT: computer tribes of Spirit's Wrath). */
  readonly gifted?: readonly number[];
}

/** Step 275: a village gives the match up. */
export interface ConcedeCommand {
  readonly kind: 'concede';
  readonly village: number;
}

/** Step 158, the weather test page only: a front standing still over a place (none: at left out). */
export interface WeatherPinCommand {
  readonly kind: 'weatherPin';
  readonly at?: readonly [number, number, number];
  readonly radiusM?: number;
  readonly storm?: boolean;
}

export type Command = BuildingCommand | UnitCommand | ClockCommand | MatchCommand | ConcedeCommand | WeatherPinCommand;

/** A command stamped with the tick it runs on (the rules apply them in the order they were issued). */
export interface QueuedCommand {
  readonly tick: number;
  readonly cmd: Command;
}

/** Game rules run at a fixed 10 ticks per second. */
export const TICKS_PER_SECOND = 10;
export const TICK_MS = 1000 / TICKS_PER_SECOND;

/** Step 160: what World.sections() adds up, in order. */
export const SECTION_NAMES = ['clock and chance', 'land', 'trees and rocks', 'buildings', 'people', 'match, weather and wild men'] as const;

/**
 * The deterministic game world. Integers only.
 * Step 2a: a tick counter, a seeded RNG stream and the planet's height grid.
 */
export class World {
  tick = 0;
  readonly seed: number;
  readonly rng: Rng;
  /** The planet's height grid, generated from the seed. */
  readonly terrain: Terrain;
  /** Every tree on the planet (a resource: where each stands is part of the rules). */
  readonly trees: TreeList;
  /** Every big boulder (they will block walking), placed after the trees. */
  readonly boulders: BoulderList;
  /** Step 64f: giant beast bones (look only). */
  readonly bones: BoneList;
  /** Step 64i: blowhole rocks on the shore (they replace step 64e's driftwood). */
  readonly blowholes: BlowholeList;
  /** Step 69: the reed beds on the lake and river edges. */
  readonly reeds: ReedBeds;
  /** Buildings (step 6b: Huts), with the plots they levelled. */
  readonly buildings: Buildings;
  /** Units (step 7b: the Kin). */
  readonly units: Units;
  /** Step 8: the time of day (the evening routine and the Hut lights follow it; so does the renderer's sky). */
  readonly clock = new DayClock();
  /** Step 9a: trees as wood (their states, the woodpiles, logs on the ground): the units' rules own it. */
  get woods(): Units['woods'] {
    return this.units.woods;
  }
  /** Step 14c: what each tribe sees now and has seen (the fog of war). */
  readonly vision: Vision;
  /** Commands waiting for their tick. */
  private readonly queue: QueuedCommand[] = [];
  /** Placeholder integer state so the checksum covers real data. */
  private accum = 0;

  constructor(seed: number, planet: PlanetSettings = CLASSIC) {
    this.seed = seed | 0;
    this.rng = new Rng(seed);
    this.wild = new Wild(this.seed);
    this.weather = new Weather(this.seed);
    this.terrain = generateTerrain(this.seed, planet);
    // Spell book: spare places at the end for the trees Wildwood grows.
    // (Step 64e's driftwood was replaced by the blowhole rocks in step 64i.)
    const planted = plantTrees(this.terrain, this.seed);
    // Step 64b: a few fallen giants (natural landmarks) among them.
    markGiants(planted, this.terrain, this.seed);
    // Step 64h: the Old Giant in its clearing.
    this.trees = withSpares(addOldGiant(planted, this.terrain, this.seed), WILD_SPARES);
    this.boulders = placeBoulders(this.terrain, this.trees, this.seed);
    this.bones = placeBones(this.terrain, this.trees, this.boulders, this.seed);
    this.blowholes = placeBlowholes(this.terrain, this.trees, this.boulders, this.seed);
    this.buildings = new Buildings(this.terrain, this.trees, this.boulders);
    // Step 8: every village's Campfire and Spirit Circle (before the Kin: their friendly areas see the levelled plots).
    this.buildings.placeVillageSites(this.terrain.villages);
    this.units = new Units(this.terrain, this.trees, this.boulders, this.buildings, this.seed, this.clock);
    this.units.blowholes = this.blowholes;
    this.units.weather = this.weather;
    // Steps 68-69: cover: the spray at the waterfalls' feet and the reed beds.
    this.reeds = placeReeds(this.terrain, this.seed);
    // (Step 87: and the Green Spires' spray and the Strangler Fig's hollow; step 95: and Emberleaf's leaf-filled hollows; step 99: and Saltshore's Great Shells.)
    const cover = [...mistPoints(this.terrain.rivers), ...this.reeds.points.map((p) => ({ face: Math.trunc(p / FACE_POINTS), k: p % FACE_POINTS })), ...jungleCover(this.terrain.jungle), ...emberCover(this.terrain.ember), ...shoreCover(this.terrain.shoreMarks)];
    if (cover.length) {
      const g = this.units.graph;
      const m = new Uint8Array(g.count);
      for (const p of cover) {
        const id = g.idOf[p.face][p.k];
        if (id >= 0) m[id] = 1;
      }
      this.units.cover = m;
    }
    // Step 72: the Steaming Springs: hot pools heal, geysers throw.
    const hot = this.terrain.hotSprings;
    if (hot) {
      const g = this.units.graph;
      const m = new Uint8Array(g.count);
      for (const p of hot.poolPoints) {
        const id = g.idOf[Math.trunc(p / FACE_POINTS)][p % FACE_POINTS];
        if (id >= 0) m[id] = 1;
      }
      this.units.hotPool = m;
      this.units.geysers = hot.geysers;
    }
    this.vision = new Vision(this.units.graph);
    this.units.sees = (tribe, point) => this.vision.sees(tribe, point);
    this.units.explored = (tribe) => this.vision.explored[tribe % VISION.tribes];
    this.torches = new Torches(this.terrain);
    // Step 234: a Shade on a Watch Tower unmasks as far as the tower sees.
    this.units.towerSightCm = (p) => nightSight(VISION.towerM, NIGHT.towerPct, this.night.at(p, this.tick)) * 100;
    this.night = new Night(this.terrain.villages.map((v) => spherifyInt(cubePos(v.face, v.i, v.j))), this.units.graph.pos, this.units.graph.count);
    this.units.dayNight = this.night;
  }

  /** Step 157: where it is night, and whether the dark shortens sight in this match. */
  readonly night: Night;

  /** Step 15b: who is playing, who is out, who won. */
  readonly match = new Match();
  /** Step 80: the wild men's bands (none unless the match asks for them). */
  readonly wild: Wild;
  /** Step 100: the weather fronts (none unless the match asks for them; no rule reads them). */
  readonly weather: Weather;
  /** Step 21: torch posts by doors and braziers along the paths (lit, or put out by enemies). */
  readonly torches: Torches;

  /**
   * Queues a command for the next tick. Every change to the rules' state goes through here, so a replay of the same
   * commands on the same ticks gives the same world.
   */
  issue(cmd: Command): QueuedCommand {
    const q = { tick: this.tick + 1, cmd };
    if (this.locked) return q;
    if (this.send) {
      this.send(cmd);
      return q;
    }
    this.queue.push(q);
    this.onIssue?.(q);
    return q;
  }

  /** Step 102: told of every command as it is given (the match record). */
  onIssue: ((q: QueuedCommand) => void) | null = null;
  /** Step 102: while a saved match is replayed, commands from anywhere else are dropped. */
  locked = false;
  /** Step 160: online, commands given here go to the other players first, and come back in a turn (src/net/onlineGame.ts). */
  send: ((cmd: Command) => void) | null = null;
  /** Step 102: forgets the commands still waiting (a replay gives its own). */
  dropCommands(): void {
    this.queue.length = 0;
  }

  step(): void {
    this.tick++;
    let n = 0;
    while (n < this.queue.length && this.queue[n].tick <= this.tick) {
      const cmd = this.queue[n++].cmd;
      if (cmd.kind === 'clock') this.clock.set(cmd.s, cmd.rate);
      else if (cmd.kind === 'startMatch') {
        this.match.start(cmd.villages);
        this.buildings.clearSites(cmd.villages, (b) => this.units.villageOfSite(b));
        if (cmd.popCap !== undefined) this.units.popCap = Math.max(1, cmd.popCap | 0);
        for (const v of cmd.gifted ?? []) this.units.spells.favour(v, WRATH_GIFT.manaPct);
        this.night.on = !!cmd.night;
        this.units.seenBy = cmd.night ? (tribe, point) => this.vision.sees(tribe, point) : null;
        if (cmd.food) {
          const at = (l: { count: number; pos: Int32Array }): [number, number, number][] => Array.from({ length: l.count }, (_, k): [number, number, number] => [l.pos[k * 3], l.pos[k * 3 + 1], l.pos[k * 3 + 2]]);
          this.units.placeGroves(cmd.villages, [...at(this.bones), ...at(this.blowholes)]);
          this.units.placeSprings(cmd.villages);
        }
        if (cmd.wild) {
          this.wild.start(cmd.wild, this.units, this.match, this.buildings);
          // Step 209: every tribe starts with one Call of Kin.
          for (const v of cmd.villages) this.units.spells.gift(v, SPELL_CALL);
        }
        if (cmd.weather) this.weather.start(cmd.weather, cmd.villages.map((v) => ({ village: v, site: this.terrain.villages[v] })), this.tick);
      }
      else if (cmd.kind === 'concede') this.match.concede(cmd.village, this.tick);
      else if (cmd.kind === 'weatherPin') this.weather.pin(cmd.at ? { at: [cmd.at[0], cmd.at[1], cmd.at[2]], radiusM: cmd.radiusM ?? 75, storm: !!cmd.storm } : null);
      else if (UNIT_COMMAND_KINDS.has(cmd.kind)) this.units.apply(cmd as UnitCommand);
      else this.buildings.apply(cmd as BuildingCommand);
    }
    if (n) this.queue.splice(0, n);
    this.clock.step();
    this.buildings.step(this.tick);
    this.terrain.stepLakes();
    this.units.step();
    if (this.wild.level) this.wild.measure(() => this.wild.step(this.tick, this.units, this.match, this.buildings));
    this.vision.step(this.tick, () => this.eyes(), () => this.glows());
    this.match.step(this.tick, this.units, this.buildings);
    this.torches.step(this.tick, this.buildings, this.units);
    this.weather.step(this.tick);
    this.accum = (this.accum + this.rng.nextInt(1000)) | 0;
  }

  /** How far someone sees on plain ground (metres): eyes() then adds what the ground and spells do to it. */
  private baseSightM(u: Unit): number {
    if (u.type === CALLER) return VISION.callerM;
    if (u.role === ROLE_SHADE) return u.lookout && u.lookT >= SCOUT.settleTicks ? VISION.lookoutM : VISION.shadeM;
    return u.role > ROLE_KIN ? VISION.warriorM : VISION.kinM;
  }

  /** Step 14c: everything that sees: living people (not Wanderers) and standing buildings that are (step 190) finished. */
  eyes(): Eye[] {
    const out: Eye[] = [];
    const T = this.tick, N = this.night;
    for (const u of this.units.list) {
      if (u.state !== ALIVE || u.role === ROLE_WANDERER || u.point < 0) continue;
      if (u.onTower) {
        // Step 14d: on a tower's platform it sees from the tower.
        const b = this.buildings.byId(u.tower);
        if (b) {
          const g = this.units.graph, point = g.idOf[b.face][pointIndex(b.i, b.j)];
          const p: [number, number, number] = [g.pos[point * 3], g.pos[point * 3 + 1], g.pos[point * 3 + 2]], dark = N.at(p, T);
          out.push({ point, p, tribe: u.tribe, sightM: nightSight(VISION.towerM, NIGHT.towerPct, dark), glowM: dark ? NIGHT.towerGlowM : 0 });
          continue;
        }
      }
      // Step 205: a Shade guarding a home sees from it as from a tower.
      let sight: number = u.role === ROLE_SHADE && this.units.guardsHome(u) ? HOME_WAR.sightM : this.baseSightM(u);
      // Step 81: open desert: people standing on it see further.
      // (Step 87: much further from the Singing Dune's crest.)
      if (this.units.dry[u.point] === 3) sight = Math.trunc((sight * SINGING_DUNE.sightPct) / 100);
      // (Step 88: and from the top of Table Rock.)
      else if (this.units.mark[u.point] === 1) sight = Math.trunc((sight * TABLE_ROCK.sightPct) / 100);
      else if (this.units.dry[u.point]) sight = Math.trunc((sight * DESERT_RULES.sightPct) / 100);
      // Step 83: in jungle undergrowth they see less far.
      else if (this.units.undergrowth[u.point]) sight = Math.trunc((sight * JUNGLE_RULES.sightPct) / 100);
      // Step 90: so they do in the Mirefen's reeds and mist.
      else if (this.units.mire[u.point] === 1) sight = Math.trunc((sight * MIRE_RULES.sightPct) / 100);
      // Step 96: from Stonecrown's high ground they see further.
      // Step 97: from Eagle's Perch, twice as far.
      else if (this.units.stone[u.point] === 3) sight = Math.trunc((sight * STONE_MARKS.sightPct) / 100);
      else if (this.units.stone[u.point] === 2) sight = Math.trunc((sight * STONE_RULES.sightPct) / 100);
      // Step 98: out on Saltshore's open sand they see further.
      else if (this.units.shore[u.point] & 1) sight = Math.trunc((sight * SHORE_RULES.sightPct) / 100);
      // Spell book batch 6: under another tribe's Swallowed Sun it sees half as far.
      // Step 157: in the dark everyone but a Shade sees less far, but a lantern from a long way off.
      const dark = N.at(u.p, T);
      if (dark && u.role !== ROLE_SHADE) sight = nightSight(sight, NIGHT.sightPct, dark);
      out.push({ point: u.point, p: u.p, tribe: u.tribe, glowM: dark ? NIGHT.glowM : 0, sightM: this.units.spells.darkFor(u.village) ? Math.trunc((sight * LAND.sun.sightPct) / 100) : sight });
    }
    const g = this.units.graph;
    for (const b of this.buildings.list) {
      // Step 190: a plot or a building still going up sees nothing. (A Hut growing a size bigger was finished before.)
      if (b.state === DESTROYED || (b.progress < PROGRESS_FULL && b.fromSize < 0)) continue;
      const v = b.village >= 0 ? b.village : this.units.villageOfSite(b);
      if (v < 0) continue;
      const point = g.idOf[b.face][pointIndex(b.i, b.j)];
      const p: [number, number, number] = [g.pos[point * 3], g.pos[point * 3 + 1], g.pos[point * 3 + 2]], dark = N.at(p, T);
      const tower = isLookout(b.type);
      const store = b.type === STOREHOUSE, byDay = tower ? VISION.towerM : store ? VISION.storeM : b.type === CIRCLE ? VISION.circleM : b.type >= LODGE_SHIELD && b.type <= LODGE_SHADE ? VISION.lodgeM : VISION.hutM;
      let sightM: number = nightSight(byDay, tower || store ? NIGHT.towerPct : b.type === CIRCLE ? NIGHT.circlePct : NIGHT.buildingPct, dark);
      // (Elliott: homes and buildings in a region lit by a Campfire see further in the dark.)
      if (dark && this.units.food.on && this.units.litAt(v, this.units.food.region[point])) sightM = Math.max(sightM, NIGHT.litM);
      // Step 157: a Campfire's light shows the ground round it.
      if (dark && b.type === CAMPFIRE) sightM = Math.max(sightM, NIGHT.fireM);
      out.push({ point, p, tribe: v % VISION.tribes, glowM: tower && dark ? NIGHT.towerGlowM : 0, sightM: this.units.spells.darkFor(v) ? Math.trunc((sightM * LAND.sun.sightPct) / 100) : sightM });
    }
    // Step 157: so do the torches by the doors and the braziers on the paths, as long as they burn.
    if (N.on)
      for (const t of this.torches.list) {
        if (!t.lit) continue;
        const dark = N.at(t.p, T);
        if (dark < NIGHT.darkPct) continue;
        out.push({ point: g.idOf[t.face][pointIndex(t.i, t.j)], p: t.p, tribe: t.tribe, sightM: t.kind === PATH_BRAZIER ? NIGHT.brazierM : NIGHT.torchM });
      }
    // Step 269: a tribe sees the spells it has cast, by day and night, until they are over.
    spellEyes(this.units, this.tick, out);
    return out;
  }

  /** Step 157: the lanterns of Kin out in the dark (a disguised Shade carries one like the rest). */
  glows(): Glow[] {
    const out: Glow[] = [];
    if (!this.night.on) return out;
    for (const u of this.units.list) {
      if (u.state !== ALIVE || u.type === CALLER || u.point < 0 || u.inside || u.lookout || this.units.veiled(u)) continue;
      if (u.role !== ROLE_KIN && !(u.role === ROLE_SHADE && u.disguisedAs >= 0)) continue;
      if (this.night.at(u.p, this.tick) < NIGHT.darkPct) continue;
      out.push({ point: u.point, p: u.p, tribe: u.tribe, ringM: NIGHT.glowRingM });
    }
    return out;
  }

  /** Step 160: checksums of the world's parts, to tell which part differs between two games (SECTION_NAMES). */
  sections(): number[] {
    const of = (...parts: ((mix: (v: number) => void) => void)[]): number => {
      let h = 0x811c9dc5;
      for (const p of parts) p((v) => { h = Math.imul(h ^ (v | 0), 0x01000193); });
      return h >>> 0;
    };
    return [
      of((mix) => { mix(this.seed); mix(this.tick); mix(this.accum); mix(this.rng.getState()); mix(this.clock.s); mix(this.clock.rate); }),
      of((mix) => { mix(this.terrain.checksum()); mix(this.terrain.lakes.checksum()); mix(riverChecksum(this.terrain.rivers)); }),
      of((mix) => { mix(treeChecksum(this.trees)); mix(boulderChecksum(this.boulders)); mix(blowholeChecksum(this.blowholes)); }),
      of((mix) => mix(this.buildings.checksum())),
      of((mix) => mix(this.units.checksum())),
      of((mix) => { this.match.checksum(mix); this.torches.checksum(mix); this.wild.checksum(mix); this.weather.checksum(mix); this.night.checksum(mix); }),
    ];
  }

  /** FNV-1a style 32-bit checksum over all world state. */
  checksum(): number {
    let h = 0x811c9dc5;
    const mix = (v: number): void => {
      h = Math.imul(h ^ (v | 0), 0x01000193);
    };
    mix(this.seed);
    mix(this.tick);
    mix(this.accum);
    mix(this.rng.getState());
    mix(this.terrain.checksum());
    mix(treeChecksum(this.trees));
    mix(boulderChecksum(this.boulders));
    mix(blowholeChecksum(this.blowholes));
    mix(this.terrain.lakes.checksum());
    mix(riverChecksum(this.terrain.rivers));
    mix(this.buildings.checksum());
    mix(this.units.checksum());
    this.match.checksum(mix);
    this.torches.checksum(mix);
    this.wild.checksum(mix);
    this.weather.checksum(mix);
    this.night.checksum(mix);
    mix(this.clock.s);
    mix(this.clock.rate);
    return h >>> 0;
  }
}
