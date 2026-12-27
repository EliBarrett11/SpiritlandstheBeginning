/**
 * Step 160: one player's side of an online match (moved here from the old game's stage 13). The relay is the clock: a
 * tick of the rules runs only once its turn has arrived, with exactly that turn's orders, so every game runs the same
 * match. No DOM, no timers, no rules: the page calls frame(now) once a frame and gives every relay message to receive().
 *
 * - Pace: ticks run at the match's speed out of a small store of turns that have arrived. When too many wait it runs
 *   more ticks a frame; far behind (a page that came back, a tab that slept) it plays forward without drawing.
 * - Checksums: every SUM_EVERY ticks, sent to the relay, which tells everyone if two games differ.
 */
import { PAUSES_PER_PLAYER, SUM_EVERY, type ClientMessage, type Order, type PlayerView, type RelayMessage, type StartInfo, type SumReport, type TribeStatus, type TurnEntry } from './protocol';

/** The match itself, as this file needs it (src/net/onlineGame.ts). */
export interface LockstepGame {
  /** One tick of the rules with this turn's orders. */
  step(turn: readonly TurnEntry[]): void;
  /** Checksums of the world's parts (the same order in every game). */
  sections(): number[];
}

/**
 * Turns kept in hand against an uneven connection, at most. It starts at none (a tick runs as soon as its turn is here),
 * grows by one after each hitch (a tick late by half a period or more) and shrinks by one after BUFFER_DECAY_MS without.
 * Each turn held is one tick (100 ms at 1x) from an order to its effect.
 */
export const TARGET_BUFFER = 2;
export const BUFFER_DECAY_MS = 20_000;
/** Most ticks one frame runs while catching up. */
export const MAX_CATCHUP_PER_FRAME = 5;
/** Further behind than this many ticks: play forward without drawing. */
export const REPLAY_ENTER = 50;
/** Milliseconds of ticks per frame while playing forward. */
export const REPLAY_BUDGET_MS = 60;
/** Ticks played forward are reported only this often (the relay takes 30 messages a second)... */
export const REPLAY_SUM_EVERY = 500;
/** ... up to this many ticks before the first live turn. */
export const LIVE_SUM_MARGIN = 100;

/** Orders kept at most while none can be sent (the oldest go). */
export const MAX_HELD = 40;

export class Lockstep {
  /** My tribe's place in start.tribes (-1: not playing) and my village. */
  readonly me: number;
  readonly village: number;
  /** Ticks per second (10 at 1x, 20 at 2x). */
  readonly tickRate: number;
  /** Every turn received, by tick (holes until they arrive). */
  readonly turns: (readonly TurnEntry[])[] = [];
  /** Turns 0 .. received-1 have all arrived; ticks run so far. */
  received = 0;
  tick = 0;
  /** Checksums worked out here: [tick, sections]. */
  readonly sums: (readonly [number, readonly number[]])[] = [];
  readonly status: TribeStatus[];
  readonly pings: number[];
  replaying = false;
  /** Who paused, when it goes on by itself (this page's clock), pauses left per tribe. */
  paused: { by: number; until: number; left: number[] } | null = null;
  /** Two games differ: the match stops for good. */
  desync: { tick: number; sums: SumReport[] } | null = null;
  /** Ticks that ran late, for the overlay. */
  hitches = 0;
  /** Turns held back now. */
  buffer = 0;
  private left: number[] | null = null;
  private game: LockstepGame | null = null;
  private loadedSent = false;
  private caughtUpSent = false;
  private endedSent = false;
  private defeatSent = false;
  /** Waiting for the store of turns to fill (at the start, and after running dry). */
  private filling = true;
  /** Orders waiting to be sent, and those sent that have not come back in a turn yet. */
  private readonly held: Order[] = [];
  private readonly sent: string[] = [];
  private linked = true;
  private lastFrame = -1;
  private lastTickAt = -1;
  private lastHitchAt = 0;
  private acc = 0;
  private liveFrom = Infinity;
  private replayFrom = 0;

  constructor(readonly start: StartInfo, slot: number, private readonly send: (msg: ClientMessage) => void, private readonly now: () => number = () => performance.now()) {
    this.me = slot < 0 ? -1 : start.tribes.findIndex((t) => t.slot === slot);
    this.village = this.me < 0 ? -1 : start.tribes[this.me].village;
    this.tickRate = 10 * Math.max(1, start.speed);
    this.status = start.tribes.map((t) => (t.ai === null ? 'playing' : 'ai'));
    this.pings = start.tribes.map(() => -1);
  }

  /** The world is made: ticks can run. (Turns that came before this wait in `turns`.) */
  attach(game: LockstepGame): void {
    this.game = game;
  }

  /** The match can be played here: the relay starts the turns when everyone has said so. */
  markLoaded(): void {
    this.loadedSent = true;
    this.send({ t: 'loaded' });
  }

  /** The same match again after the connection came back: tell the relay again. */
  reconnected(): void {
    this.caughtUpSent = false;
    if (this.loadedSent) this.send({ t: 'loaded' });
  }

  get behind(): number {
    return this.received - this.tick;
  }

  /** The first turn has come: the match is on. */
  get begun(): boolean {
    return this.received > 0;
  }

  /** Do ticks run now (not paused, stopped or waiting for the others)? */
  get running(): boolean {
    return this.begun && !this.paused && !this.desync && !this.replaying;
  }

  /** How far into the next tick this frame is, 0..1 (1 while waiting for a turn). */
  get alpha(): number {
    if (this.filling || !this.running) return 1;
    return Math.max(0, Math.min(1, (this.acc * this.tickRate) / 1000));
  }

  /** How far the playing forward is, 0..1. */
  get progress(): number {
    const span = this.received - this.replayFrom;
    return this.replaying && span > 0 ? Math.min(1, (this.tick - this.replayFrom) / span) : 1;
  }

  get canOrder(): boolean {
    return this.me >= 0 && this.status[this.me] === 'playing' && this.running;
  }

  /**
   * An order of mine: to the relay; it comes back in a turn. One given while the relay would not take it (this game is
   * catching up, the connection is being made again, a pause) waits and goes out as soon as it can. False when I have
   * nothing to order any more.
   */
  order(cmd: Order): boolean {
    const st = this.status[this.me];
    if (this.me < 0 || this.desync || st === 'left' || st === 'defeated') return false;
    this.held.push(cmd);
    if (this.held.length > MAX_HELD) this.held.shift();
    this.flush();
    return true;
  }

  private flush(): void {
    while (this.held.length && this.linked && this.canOrder) {
      const cmd = this.held.shift()!;
      this.sent.push(JSON.stringify(cmd));
      this.send({ t: 'cmd', cmd });
    }
  }

  /** The connection broke: orders wait until the relay has us back and has told everything that happened. */
  disconnected(): void {
    this.linked = false;
  }

  /** My orders in turns that arrived: they (and any before them) are no longer on their way. */
  private arrived(turn: readonly TurnEntry[]): void {
    if (!this.sent.length) return;
    for (const e of turn) {
      if (!('c' in e) || e.v !== this.village) continue;
      const k = this.sent.indexOf(JSON.stringify(e.c));
      if (k >= 0) this.sent.splice(0, k + 1);
    }
  }

  /** Pauses I have left (as far as told: PAUSES_PER_PLAYER until the first pause). */
  get pausesLeft(): number {
    return this.left?.[this.me] ?? PAUSES_PER_PLAYER;
  }

  pause(on: boolean): void {
    if (on !== !!this.paused) this.send({ t: on ? 'pause' : 'resume' });
  }

  /** My tribe is out, while others play on. */
  defeated(): void {
    if (this.defeatSent || this.me < 0 || this.replaying) return;
    this.defeatSent = true;
    this.send({ t: 'defeated' });
  }

  /** The rules ended the match. */
  ended(tick: number, winner: number): void {
    if (this.endedSent || this.me < 0) return;
    this.endedSent = true;
    this.send({ t: 'ended', tick, winner });
  }

  receive(msg: RelayMessage): void {
    switch (msg.t) {
      case 'turn':
        if (this.liveFrom === Infinity) this.liveFrom = Math.max(0, msg.tick - LIVE_SUM_MARGIN);
        this.take(msg.tick, [msg.cmds]);
        break;
      case 'turns':
        this.take(msg.from, msg.turns);
        break;
      case 'players':
        this.onPlayers(msg.players);
        break;
      case 'note':
        if (this.status[msg.tribe] !== undefined) this.setStatus(msg.tribe, ({ dropped: 'dropped', back: 'playing', ai: 'ai', left: 'left' } as const)[msg.what]);
        break;
      case 'paused':
        this.left = [...msg.left];
        this.paused = { by: msg.by, until: this.now() + msg.ms, left: [...msg.left] };
        break;
      case 'resumed':
        this.paused = null;
        break;
      case 'desync':
        this.desync = { tick: msg.tick, sums: msg.sums };
        break;
    }
  }

  /** One frame: runs the ticks that are due (or a slice of playing forward). Returns how many. */
  frame(now: number = this.now()): number {
    const elapsed = this.lastFrame < 0 ? 0 : Math.max(0, Math.min(250, now - this.lastFrame));
    this.lastFrame = now;
    if (this.desync || !this.game) return 0;
    if (this.paused) {
      this.filling = true;
      this.lastTickAt = -1;
    }
    if (!this.replaying && this.behind > REPLAY_ENTER) {
      this.replaying = true;
      this.replayFrom = this.tick;
    }
    const ran = this.replaying ? this.playForward(REPLAY_BUDGET_MS) : this.pace(now, elapsed);
    this.flush(); // (at once when the catching up is over, not after a slow picture)
    // Everything played again: the computer gives my tribe back.
    if (!this.replaying && this.me >= 0 && this.status[this.me] === 'ai' && !this.caughtUpSent && this.behind <= this.buffer + 2) {
      this.caughtUpSent = true;
      this.send({ t: 'caughtUp' });
    }
    return ran;
  }

  /** Ticks for at most budgetMs, until all turns here have run. */
  private playForward(budgetMs: number): number {
    const t0 = performance.now();
    let n = 0;
    while (this.behind > 0) {
      this.stepOne();
      n++;
      if (performance.now() - t0 >= budgetMs) break;
    }
    if (this.behind <= this.buffer + 1) {
      this.replaying = false;
      this.filling = true;
      this.acc = 0;
      this.lastTickAt = -1;
    }
    return n;
  }

  /** The ticks due at the match's speed, out of the turns that are here. */
  private pace(now: number, elapsed: number): number {
    const period = 1000 / this.tickRate, behind = this.behind;
    this.acc += elapsed;
    const due = Math.floor(this.acc / period);
    this.acc -= due * period;
    let n = 0;
    if (this.filling) {
      this.acc = 0;
      if (behind > this.buffer) {
        this.filling = false;
        n = 1;
      }
    } else {
      n = Math.min(due, behind);
      if (n < due) { // ran dry
        this.filling = true;
        this.acc = 0;
      }
    }
    if (behind - n > this.buffer + 2) n = Math.min(behind - this.buffer, MAX_CATCHUP_PER_FRAME);
    for (let k = 0; k < n; k++) this.stepOne();
    if (n > 0) {
      let grew = false;
      if (this.lastTickAt >= 0 && (now - this.lastTickAt) / n > 1.5 * period) {
        this.hitches++;
        this.lastHitchAt = now;
        if (this.buffer < TARGET_BUFFER) {
          this.buffer++;
          grew = true;
        }
      }
      // (The gap a growing store makes on purpose is no hitch.)
      this.lastTickAt = grew ? -1 : now;
    }
    if (this.buffer > 0 && now - this.lastHitchAt > BUFFER_DECAY_MS) {
      this.buffer--;
      this.lastHitchAt = now;
    }
    return n;
  }

  private stepOne(): void {
    const game = this.game!;
    game.step(this.turns[this.tick]);
    this.tick++;
    if (this.tick % SUM_EVERY !== 0 || (this.tick < this.liveFrom && this.tick % REPLAY_SUM_EVERY !== 0)) return;
    const sections = game.sections();
    this.sums.push([this.tick, sections]);
    const st = this.status[this.me];
    if (st !== 'playing' && st !== 'ai') return;
    this.send({ t: 'sum', tick: this.tick, sum: sections.reduce((h, s) => Math.imul(h ^ s, 0x01000193) >>> 0, 0x811c9dc5), sections });
  }

  private take(from: number, list: readonly (readonly TurnEntry[])[]): void {
    // (After a reconnect the relay sends all the turns again: the ones here already are left.)
    list.forEach((t, k) => {
      if (this.turns[from + k] !== undefined) return;
      this.turns[from + k] = t;
      this.arrived(t);
    });
    while (this.turns[this.received] !== undefined) this.received++;
  }

  private onPlayers(players: readonly PlayerView[]): void {
    for (const p of players) {
      if (this.status[p.tribe] === undefined) continue;
      this.setStatus(p.tribe, p.status);
      this.pings[p.tribe] = p.ping;
    }
    if (this.linked) return;
    // Back in, with every turn there: my orders in none of them were lost with the connection, and go again.
    this.linked = true;
    this.held.unshift(...this.sent.splice(0).map((c) => JSON.parse(c) as Order));
  }

  private setStatus(tribe: number, st: TribeStatus): void {
    if (this.status[tribe] === st) return;
    this.status[tribe] = st;
    if (tribe === this.me && st !== 'ai') this.caughtUpSent = false;
  }
}
