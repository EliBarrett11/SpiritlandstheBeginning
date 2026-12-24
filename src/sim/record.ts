/**
 * Step 102: a match written down so it can be picked up again. The rules give the same world for the same commands on
 * the same ticks, so a save is the player's commands (the computer rivals think again and give theirs again), with
 * checksums along the way that tell when a replay no longer matches (an update changed the rules). Pure, like the rest
 * of src/sim.
 */
import type { Command, World } from './world';

export interface MatchRecord {
  /** The tick the match began on (the rivals started thinking). */
  readonly begin: number;
  /** The tick it was saved on. */
  readonly tick: number;
  /** [tick, checksum], oldest first; the last one is the save's own tick. */
  readonly marks: readonly (readonly [number, number])[];
  /** [tick, command], in the order they were given. */
  readonly cmds: readonly (readonly [number, Command])[];
}

/** Writes down every command given to a world from now on, but not the rivals' (`rivals`). */
export class MatchRecorder {
  begin = -1;
  private readonly parts: string[] = [];
  private readonly marks: [number, number][] = [];
  private off = false;

  constructor(private readonly world: World) {
    world.onIssue = (q) => {
      if (!this.off) this.parts.push(JSON.stringify([q.tick, q.cmd]));
    };
  }

  /** Runs the rivals' thinking: what they order is not written down (a replay has them think again). */
  rivals(think: () => void): void {
    this.off = true;
    think();
    this.off = false;
  }

  /** Starts again from nothing (a replay gives every command once more). */
  restart(): void {
    this.parts.length = this.marks.length = 0;
    this.begin = -1;
  }

  /** Notes the world's checksum on this tick. */
  mark(): void {
    const last = this.marks[this.marks.length - 1];
    if (!last || last[0] !== this.world.tick) this.marks.push([this.world.tick, this.world.checksum()]);
  }

  /** The record so far as JSON (a MatchRecord). */
  json(): string {
    return `{"begin":${this.begin},"tick":${this.world.tick},"marks":${JSON.stringify(this.marks)},"cmds":[${this.parts.join(',')}]}`;
  }
}

/** Plays a record into a fresh world of the same planet, as fast as it can. */
export class MatchReplay {
  /** A checksum along the way was different: the rules are not the ones the match was played with. */
  differs = false;
  done = false;
  private next = 0;
  private mark = 0;
  private begun = false;

  /** begin: makes the rivals (without the startMatch command, which is in the record); step: rivals, then the rules. */
  constructor(private readonly world: World, private readonly rec: MatchRecord, private readonly begin: () => void, private readonly step: () => void) {
    world.dropCommands();
    world.locked = true;
  }

  get progress(): number {
    return this.rec.tick ? this.world.tick / this.rec.tick : 1;
  }

  /** Plays on until the end or until `stop` says so. Commands from anywhere else are refused until it is done. */
  run(stop: () => boolean): void {
    const w = this.world, r = this.rec;
    w.locked = false;
    while (!this.done) {
      if (this.mark < r.marks.length && r.marks[this.mark][0] === w.tick) {
        if (r.marks[this.mark][1] !== w.checksum()) {
          this.differs = this.done = true;
          break;
        }
        this.mark++;
      }
      if (!this.begun && w.tick >= r.begin) {
        this.begun = true;
        this.begin();
      }
      // The commands for the coming tick (at the end: those given while it stood paused).
      while (this.next < r.cmds.length && r.cmds[this.next][0] <= w.tick + 1) w.issue(r.cmds[this.next++][1]);
      if (w.tick >= r.tick) this.done = true;
      else if (stop()) break;
      else this.step();
    }
    w.locked = !this.done;
  }
}
