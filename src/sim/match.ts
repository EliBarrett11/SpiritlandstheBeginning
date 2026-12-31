/**
 * Step 15b: the match itself, in the rules: which villages are playing, who is out, who won, and a tally per side for
 * the end screen. Pure and deterministic like the rest of src/sim (it only reads the world once a second).
 *
 * A side is out when it has nobody left: no Kin and no warriors (Kin training inside a lodge count). Empty Huts
 * bring nobody into the world once the whole tribe is gone (birthRoom), and a Spiritcaller alone does not keep a side in.
 * Step 275: a side that concedes is out at once, whoever it has left.
 * The match is over when one side is left (it wins), or none (a draw), or when a Last Gathering is won (step 167).
 */
import { DESTROYED, HUT, LODGE_SHADE, LODGE_SHIELD, STOREHOUSE, TOWER, type Buildings } from './buildings';
import { ALIVE, DEAD, DOWN, DROWNED, FLYING, isWarrior, KIN, type Units } from './units';

/** How often the match is checked (ticks). */
export const MATCH_EVERY = 10;

export interface SideTally {
  /** Most people (Kin and warriors) it ever had at once. */
  peak: number;
  /** Its people that died (killed, drowned, swallowed). */
  lost: number;
  /** Buildings it finished, and of its buildings destroyed. */
  built: number;
  razed: number;
  /** Warriors trained (warriors seen for the first time). */
  trained: number;
  /** Step 102: enemies its people killed in fights, logs cut, spells cast. */
  kills: number;
  logs: number;
  casts: number;
  /** Step 102: its people (Kin and warriors) every HISTORY_EVERY ticks, for the end screen's graph. */
  readonly history: number[];
  /** Its warriors at the same times. */
  readonly army: number[];
}

/** Step 102: how often the people are written down for the graph (ticks: 30 s). */
export const HISTORY_EVERY = 300;

export class Match {
  /** The villages playing (in seat order). */
  readonly sides: number[] = [];
  /** Per side: out (and the tick it went out), or -1. */
  readonly outAt: number[] = [];
  readonly tally: SideTally[] = [];
  /** Step 275: the villages that conceded. */
  readonly conceded: number[] = [];
  /** The winning village, -1 none yet, -2 a draw. */
  winner = -1;
  /** The tick the match ended (-1 still on). */
  endedAt = -1;
  private readonly seenDead = new Set<number>();
  private readonly seenWarrior = new Set<number>();
  private readonly seenBuilt = new Set<number>();
  private readonly ownerOf = new Map<number, number>();
  /** Buildings already counted as lost (a destroyed one stays in the list a while; count it once). */
  private readonly razedIds = new Set<number>();

  /** Starts a match between these villages (from the next check). */
  start(villages: readonly number[]): void {
    this.sides.length = this.outAt.length = this.tally.length = this.conceded.length = 0;
    for (const v of villages) {
      this.sides.push(v);
      this.outAt.push(-1);
      this.tally.push({ peak: 0, lost: 0, built: 0, razed: 0, trained: 0, kills: 0, logs: 0, casts: 0, history: [], army: [] });
    }
    for (const set of [this.seenDead, this.seenWarrior, this.seenBuilt, this.razedIds]) set.clear();
    this.ownerOf.clear();
    this.winner = -1;
    this.endedAt = -1;
  }

  get on(): boolean {
    return this.sides.length > 1 && this.endedAt < 0;
  }

  /** Step 275: a village gives the match up: it is out now (the end itself comes with the next check). */
  concede(village: number, tick: number): void {
    const k = this.sides.indexOf(village);
    if (!this.on || k < 0 || this.outAt[k] >= 0) return;
    this.outAt[k] = tick;
    this.conceded.push(village);
  }

  /** Once every MATCH_EVERY ticks: the tallies, who is out, and the end. */
  step(tick: number, units: Units, buildings: Buildings): void {
    if (!this.on || tick % MATCH_EVERY !== 0) return;
    const people = this.sides.map(() => 0);
    const army = this.sides.map(() => 0);
    const seat = (v: number): number => this.sides.indexOf(v);
    for (const u of units.list) {
      const k = seat(u.village);
      if (k < 0 || u.type !== KIN || u.role > 4 || u.phantomT) continue; // (step 165: a Shadow Host is nobody)
      if (u.state === ALIVE) {
        people[k]++;
        if (isWarrior(u)) army[k]++;
        if (isWarrior(u) && !this.seenWarrior.has(u.id)) {
          this.seenWarrior.add(u.id);
          this.tally[k].trained++;
        }
      } else if (u.state === DOWN || (u.state === FLYING && !u.killed)) people[k]++; // (Step 205: knocked over is not out.)
      else if ((u.state === DEAD || u.state === DROWNED) && !this.seenDead.has(u.id)) {
        this.seenDead.add(u.id);
        this.tally[k].lost++;
      }
    }
    const standing = new Set<number>();
    for (const b of buildings.list) {
      const v = b.village >= 0 ? b.village : units.villageOfSite(b);
      const k = seat(v);
      if (k < 0 || this.razedIds.has(b.id)) continue;
      if (!this.ownerOf.has(b.id)) this.ownerOf.set(b.id, k);
      const counts = b.type === HUT || (b.type >= LODGE_SHIELD && b.type <= LODGE_SHADE) || b.type === TOWER || b.type === STOREHOUSE;
      if (!counts || b.state === DESTROYED) continue;
      standing.add(b.id);
      if (b.progress >= 1000 && !this.seenBuilt.has(b.id)) {
        this.seenBuilt.add(b.id);
        this.tally[k].built++;
      }
    }
    // Buildings that were seen and are gone or destroyed now.
    for (const [id, k] of this.ownerOf) {
      if (standing.has(id) || !this.seenBuilt.has(id)) continue;
      this.tally[k].razed++;
      this.ownerOf.delete(id);
      this.razedIds.add(id);
    }
    let left = 0, last = -1;
    for (let k = 0; k < this.sides.length; k++) {
      const t = this.tally[k], v = this.sides[k];
      t.peak = Math.max(t.peak, people[k]);
      t.kills = units.kills[v] ?? 0;
      t.logs = units.logsCut[v] ?? 0;
      t.casts = units.casts[v] ?? 0;
      if (tick % HISTORY_EVERY === 0) {
        t.history.push(people[k]);
        t.army.push(army[k]);
      }
      if (this.outAt[k] < 0 && people[k] === 0) this.outAt[k] = tick;
      if (this.outAt[k] < 0) {
        left++;
        last = this.sides[k];
      }
    }
    // Step 167: the Last Gathering decides it: the last tribe standing in its ring wins, everyone else is out.
    const G = units.gathering;
    if (G && G.winner >= 0) {
      const w = this.sides.findIndex((v) => v % 4 === G.winner);
      if (w >= 0) {
        for (let k = 0; k < this.sides.length; k++) if (k !== w && this.outAt[k] < 0) this.outAt[k] = tick;
        this.winner = this.sides[w];
        this.endedAt = tick;
        return;
      }
    }
    if (left <= 1) {
      this.winner = left === 1 ? last : -2;
      this.endedAt = tick;
    }
  }

  checksum(mix: (v: number) => void): void {
    mix(this.sides.length);
    for (let k = 0; k < this.sides.length; k++) {
      mix(this.sides[k]); mix(this.outAt[k]);
      const t = this.tally[k];
      mix(t.peak); mix(t.lost); mix(t.built); mix(t.razed); mix(t.trained); mix(t.kills); mix(t.logs); mix(t.casts);
    }
    mix(this.winner); mix(this.endedAt);
    for (const v of this.conceded) mix(v);
  }
}
