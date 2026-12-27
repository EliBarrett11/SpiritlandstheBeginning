/**
 * Step 160: an online match's world: how it is set up (the same on every player's computer, whoever's tribe is whose),
 * how a turn's orders reach the rules, and the computer players. Every game runs the computer tribes itself: they think
 * the same thoughts on the same ticks, so nothing about them is sent. No DOM and nothing drawn (tests run it whole).
 */
import { NORMAL, nearestSide, Rival } from '../ai/rival';
import { characterOf } from '../ai/nature';
import type { Command, World } from '../sim/world';
import { START_SIZES, type MatchSetup } from '../ui/matchSetup';
import type { Lockstep, LockstepGame } from './lockstep';
import { allowed, isOrder } from './orders';
import { plainIntegerJson, type Order, type StartInfo, type TurnEntry } from './protocol';

/** People living in the villages nobody plays, and Spiritcallers: as in a match against the computer. */
const PEOPLE = 400;
const CALLERS = 4;

/** The villages playing, lowest first (the order everything is set up in). */
export function sidesOf(start: StartInfo): number[] {
  return start.tribes.map((t) => t.village).sort((a, b) => a - b);
}

export class OnlineGame implements LockstepGame {
  /** The computer players, lowest village first. */
  rivals: Rival[] = [];
  /** Wraps the computer players' thinking (the page measures it). */
  measure: (fn: () => void) => void = (fn) => fn();
  /** The interface gave an order that can't be sent (told once per kind). */
  private readonly odd = new Set<string>();

  constructor(readonly world: World, readonly net: Lockstep, private readonly setup: MatchSetup) {
    if (world.tick !== 0) throw new Error('an online match starts on a new world');
    world.dropCommands(); // (nothing the page did before counts)
    const sides = sidesOf(net.start), size = START_SIZES[setup.start];
    for (const v of sides) world.issue({ kind: 'setupVillage', village: v, huts: size.huts, kin: size.kin, wood: size.wood });
    const homes = world.terrain.villages.map((_, v) => v).filter((v) => !sides.includes(v));
    const rest = PEOPLE - sides.length * size.kin;
    homes.forEach((v, k) => world.issue({ kind: 'spawnKin', village: v, count: Math.trunc(rest / homes.length) + (k < rest % homes.length ? 1 : 0), wander: true }));
    for (let v = 0; v < Math.min(CALLERS, world.terrain.villages.length); v++) world.issue({ kind: 'spawnCaller', village: v });
    for (const v of sides) {
      const ai = net.start.tribes.find((t) => t.village === v)!.ai;
      if (ai !== null) this.takeOver(v, ai);
    }
    world.issue({ kind: 'startMatch', villages: sides, popCap: setup.pop, wild: setup.wild, weather: setup.weather, food: 1, night: 1 });
    // From here on whatever the interface orders goes to the relay, and reaches the rules in a turn.
    world.send = (cmd) => this.order(cmd);
    net.attach(this);
  }

  private order(cmd: Command): void {
    if (!isOrder(cmd.kind)) return;
    const c = JSON.parse(JSON.stringify(cmd)) as Order;
    if (!plainIntegerJson(c)) {
      if (!this.odd.has(cmd.kind)) console.warn('[online] an order that is not whole numbers was not sent', c);
      this.odd.add(cmd.kind);
      return;
    }
    this.net.order(c);
  }

  private takeOver(v: number, level: number): void {
    if (this.rivals.some((r) => r.village === v)) return;
    this.rivals.push(new Rival(this.world, v, level, nearestSide(this.world, v, sidesOf(this.net.start)), characterOf(this.world.terrain.seed, this.setup.luck, v, this.setup.ways === 1)));
    this.rivals.sort((a, b) => a.village - b.village);
  }

  step(turn: readonly TurnEntry[]): void {
    const w = this.world, send = w.send;
    w.send = null;
    if (this.rivals.length) this.measure(() => { for (const r of this.rivals) r.step(); });
    for (const e of turn) {
      if ('ai' in e) {
        if (e.ai) this.takeOver(e.v, NORMAL);
        else this.rivals = this.rivals.filter((r) => r.village !== e.v);
        continue;
      }
      const c = allowed(w, e.v, e.c as unknown as Command);
      if (c) w.issue(c);
    }
    w.step();
    w.send = send;
  }

  sections(): number[] {
    return this.world.sections();
  }
}
