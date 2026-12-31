/**
 * Step 15a: a headless match between two computer rivals (no drawing): the same rules and commands as the game, as
 * fast as the machine runs them. For tuning and for the tests (test/rival15a.test.ts); `npm run ai:duel` runs a set.
 */
import { CLASSIC, type PlanetSettings } from '../sim/planetSettings';
import { World } from '../sim/world';
import { DESTROYED, HUT, LODGE_SHIELD, TOWER } from '../sim/buildings';
import { ALIVE, CALLER, DEAD, DROWNED, isWarrior, KIN, ROLE_WANDERER } from '../sim/units';
import { nearestSide, Rival } from './rival';
import type { Character } from './nature';

export interface SideReport {
  village: number;
  level: number;
  kin: number;
  warriors: number;
  huts: number;
  lodges: number;
  towers: number;
  /** Buildings of this side destroyed. */
  lost: number;
  /** People of this side that died (killed, drowned). */
  died: number;
  callerAlive: boolean;
  placed: number;
  trained: number;
  waves: number;
  casts: number;
  raids: number;
  /** Step 16b: outposts placed, waves pulled back, Spiritcaller pulled back, her deaths, the spells it cast (kinds). */
  outposts: number;
  retreats: number;
  saves: number;
  callerDeaths: number;
  spellKinds: number;
  /** Balloons it sent over the water with warriors aboard. */
  flights: number;
  /** Hunts for its foe's last people. */
  hunts: number;
  /** Bands and feints sent, plans changed. */
  bands: number;
  feints: number;
  plans: number;
}

export interface DuelReport {
  seed: number;
  ticks: number;
  /** One report per side (step 40: two or more sides). */
  sides: SideReport[];
  /** The side ahead: the winner if the match ended, else the most people and buildings left (-1 even). */
  ahead: number;
  /** Step 15b: the winning side (0 or 1), -1 still on at the end, -2 a draw; and the tick it ended. */
  winner: number;
  endedAt: number;
  checksum: number;
}

/** What each side starts with (the match setup's START_SIZES; step 221: store 0 for no Storehouse). */
export interface DuelStart { huts: number; kin: number; wood: number; store?: number }

/**
 * Sets up villages as at a match start and lets a rival play each for `ticks` ticks. Two villages by default; step 40:
 * more make a free-for-all (each rival goes for the nearest side and turns on the next when it is out).
 */
export function runDuel(seed: number, ticks: number, levels: readonly number[] = [1, 1], villages: readonly number[] = [0, 1], every?: (w: World, rivals: readonly Rival[]) => void, wild = 0, food = 0, night = 0, weather = 0, characters: readonly (Character | null)[] = [], start: DuelStart = { huts: 4, kin: 16, wood: 5 }, planet: PlanetSettings = CLASSIC): DuelReport {
  const w = new World(seed, planet);
  for (const v of villages) {
    w.issue({ kind: 'setupVillage', village: v, ...start });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  // Step 80: wild men, step 145: food, only when asked for (0: none, as before). Step 157: night too.
  w.issue({ kind: 'startMatch', villages: [...villages], wild, food, night, weather });
  const rivals = villages.map((v, k) => new Rival(w, v, levels[k] ?? levels[0], nearestSide(w, v, villages), characters[k] ?? null));
  const died = villages.map(() => 0);
  const counted = new Set<number>();
  /** Every building ever seen, by id: its village (destroyed buildings may leave the list). */
  const owner = new Map<number, number>();
  for (let t = 0; t < ticks; t++) {
    for (const r of rivals) r.step();
    w.step();
    // Step 15b: the match is over (a side is out): stop there.
    if (w.match.endedAt >= 0) break;
    if (t % 10 === 0) {
      for (const u of w.units.list)
        if ((u.state === DEAD || u.state === DROWNED) && !counted.has(u.id)) {
          counted.add(u.id);
          const k = villages.indexOf(u.village);
          if (k >= 0) died[k]++;
        }
      for (const b of w.buildings.list) if (!owner.has(b.id)) owner.set(b.id, w.units.villageOfSite(b));
      every?.(w, rivals);
    }
  }
  const sides = rivals.map((r, k): SideReport => {
    const v = r.village;
    const U = w.units;
    const own = w.buildings.list.filter((b) => U.villageOfSite(b) === v);
    const alive = own.filter((b) => b.state !== DESTROYED);
    // (Wild men have a village number too, but are nobody's.)
    const people = U.list.filter((u) => u.village === v && u.state === ALIVE && u.role !== ROLE_WANDERER && !u.phantomT);
    return {
      village: v,
      level: r.level,
      kin: people.filter((u) => u.type === KIN && !isWarrior(u)).length,
      warriors: people.filter((u) => isWarrior(u)).length,
      huts: alive.filter((b) => b.type === HUT).length,
      lodges: alive.filter((b) => b.type >= LODGE_SHIELD && b.type < TOWER).length,
      towers: alive.filter((b) => b.type === TOWER).length,
      lost: [...owner].filter(([id, ov]) => ov === v && !alive.some((b) => b.id === id)).length,
      died: died[k],
      callerAlive: people.some((u) => u.type === CALLER),
      placed: r.log.placed.length,
      trained: r.log.trained,
      waves: r.log.waves,
      casts: r.log.casts.reduce((a, b) => a + b, 0),
      raids: r.log.raids,
      outposts: r.log.outposts,
      retreats: r.log.retreats,
      saves: r.log.saves,
      callerDeaths: U.callerDeaths[v] ?? 0,
      spellKinds: r.log.casts.filter((n) => n > 0).length,
      flights: r.log.flights,
      hunts: r.hunt.log.hunts,
      bands: r.band.sent,
      feints: r.log.feints,
      plans: r.log.plans,
    };
  });
  const score = (s: SideReport): number => s.kin + s.warriors * 2 + s.huts * 3 + s.lodges * 5 - s.lost * 3;
  const scores = sides.map(score);
  const top = Math.max(...scores);
  const M = w.match;
  const winner = M.winner >= 0 ? villages.indexOf(M.winner) : M.winner === -2 ? -2 : -1;
  const ahead = winner >= 0 ? winner : scores.filter((x) => x === top).length > 1 ? -1 : scores.indexOf(top);
  return { seed, ticks: w.tick, sides, ahead, winner, endedAt: M.endedAt, checksum: w.checksum() };
}
