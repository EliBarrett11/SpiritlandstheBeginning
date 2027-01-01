/**
 * Step 160: a whole online match without a browser: the relay's room with a pretend clock, two players' sessions over a
 * pretend network with delay, jitter and hold-ups, and the real rules in each. Their worlds must stay the same.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RelayRoom, type RelaySocket } from '../../server/relay/room';
import { MemoryStore, type SocketLike } from '../../src/net/connection';
import { OnlineGame } from '../../src/net/onlineGame';
import { allowed, isOrder } from '../../src/net/orders';
import { AI_TAKEOVER_MS, SUM_EVERY } from '../../src/net/protocol';
import { cleanCode, inviteLink, OnlineSession, relayUrl } from '../../src/net/session';
import { ALIVE, CALLER, KIN } from '../../src/sim/units';
import { type Command, SECTION_NAMES, World } from '../../src/sim/world';
import { lobbyUrl, onlineMatchUrl, settingsLine, setupOf, sharedSetup } from '../../src/ui/lobby';
import { LEVEL_WRATH, WRATH_GIFT } from '../../src/sim/matchOptions';
import { readSetup } from '../../src/ui/matchSetup';

/** A small repeatable generator for the delays. */
function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Player {
  session!: OnlineSession;
  game: OnlineGame | null = null;
  /** Loading takes a while; then the world is made. */
  loadAt = Infinity;
  store = new MemoryStore();
  cut: (() => void) | null = null;
  constructor(readonly name: string, readonly baseMs: number) {}
  get net() { return this.session.net!; }
  get world() { return this.game!.world; }
}

class Table {
  now = 1000;
  readonly room: RelayRoom;
  readonly players: Player[] = [];
  private readonly random = dice(5);
  private readonly events: { at: number; run: () => void }[] = [];

  constructor() {
    this.room = new RelayRoom('ABCDE', { now: () => this.now, random: dice(9) });
    this.room.create();
  }

  at(ms: number, run: () => void): void {
    const e = { at: ms, run };
    let k = this.events.length;
    while (k > 0 && this.events[k - 1].at > ms) k--;
    this.events.splice(k, 0, e);
  }

  private socket(p: Player): SocketLike {
    let up = 0, down = 0, open = true, closed = false;
    // (Now and then a lost packet is sent again: that message and all after it are held up.)
    const wait = (last: number): number => Math.max(last, this.now + p.baseMs + this.random() * 40 + (this.random() < 0.01 ? 300 : 0));
    const c: SocketLike = {
      readyState: 0, onopen: null, onmessage: null, onclose: null, onerror: null,
      send: (text) => { if (open) this.at((up = wait(up)), () => { if (!closed) this.room.message(relay, text); }); },
      close: () => cut(1000),
    };
    const relay: RelaySocket = {
      send: (text) => { this.at((down = wait(down)), () => { if (open) c.onmessage?.({ data: text }); }); },
      close: (code) => { this.at((down = wait(down)), () => cut(code ?? 1000)); },
    };
    const cut = (code: number): void => {
      if (!open) return;
      open = false;
      this.at(this.now + p.baseMs, () => { closed = true; this.room.close(relay); });
      c.onclose?.({ code, reason: '' });
    };
    p.cut = () => cut(1006);
    this.at((up = wait(up)), () => {
      this.room.connect(relay, 'http://localhost:4173');
      this.at((down = wait(down)), () => { (c as { readyState: number }).readyState = 1; c.onopen?.({}); });
    });
    return c;
  }

  /** Opens the page (again: `store` keeps its token). */
  visit(p: Player, loadMs = 500): void {
    p.game = null;
    p.loadAt = Infinity;
    p.session = new OnlineSession({
      url: 'ws://x', code: 'ABCDE', name: p.name, store: p.store, lasting: null, now: () => this.now, socketFactory: () => this.socket(p),
      setTimer: (fn, ms) => this.at(this.now + ms, fn),
    });
    p.session.on = { start: () => { p.loadAt = this.now + loadMs; } };
    if (!this.players.includes(p)) this.players.push(p);
  }

  frame(play?: (p: Player) => void): void {
    this.now += 16;
    while (this.events.length && this.events[0].at <= this.now) this.events.shift()!.run();
    this.room.tick(this.now);
    for (const p of this.players) {
      p.session.pump();
      if (this.now >= p.loadAt) {
        p.loadAt = Infinity;
        const setup = readSetup(new URLSearchParams(p.net.start.setup));
        p.game = new OnlineGame(new World(setup.seed, setup.planet), p.net, setup);
        p.net.markLoaded();
      }
      if (!p.game) continue;
      if (p.net.frame(this.now) && p.net.canOrder) play?.(p);
    }
  }

  until(done: () => boolean, maxMs: number, play?: (p: Player) => void): boolean {
    for (const end = this.now + maxMs; this.now < end; this.frame(play)) if (done()) return true;
    return done();
  }

  start(a: Player, b: Player, setup = 'seed=3&pop=50'): void {
    expect(this.until(() => a.session.slot >= 0 && b.session.slot >= 0, 3000)).toBe(true);
    a.session.send({ t: 'settings', settings: { setup, speed: 1 } });
    this.until(() => false, 500);
    b.session.send({ t: 'ready', on: true });
    this.until(() => false, 500);
    a.session.send({ t: 'start' });
    expect(this.until(() => a.game !== null && b.game !== null && a.net.begun && b.net.begun, 20_000)).toBe(true);
  }
}

const own = (p: Player, type: number = KIN): number[] => p.world.units.list.filter((u) => u.village === p.net.village && u.type === type && u.state === ALIVE).map((u) => u.id);

/** Orders as a player gives them, and some they may not give. */
function play(p: Player): void {
  const w = p.world, v = p.net.village, t = w.tick + p.baseMs;
  if (t % 90 === 5) w.issue({ kind: 'moveUnits', ids: own(p).slice(0, 4), target: [...w.units.villagePos(1 - v)] as [number, number, number] });
  if (t % 130 === 7) w.issue({ kind: 'pray', ids: own(p).slice(4, 7) });
  if (t % 200 === 9) w.issue({ kind: 'setBusy', village: v, on: false });
  if (t % 170 === 11) w.issue({ kind: 'spellCharge', village: v, spell: 1, on: true });
  // A debug key, and the other tribe's people.
  if (t % 110 === 3) w.issue({ kind: 'fillSpells', village: v });
  if (t % 110 === 4) w.issue({ kind: 'stop', ids: w.units.list.filter((u) => u.village !== v).map((u) => u.id) });
}

function same(a: Player, b: Player): void {
  const other = new Map(b.net.sums);
  let n = 0;
  for (const [tick, s] of a.net.sums) {
    if (!other.has(tick)) continue;
    n++;
    expect([tick, ...s]).toEqual([tick, ...other.get(tick)!]);
  }
  expect(n).toBeGreaterThan(5);
  expect(a.net.desync ?? b.net.desync).toBeNull();
}

describe('step 160: online', () => {
  it('two players stay in step; one drops, the computer plays on, and the page comes back into the match', () => {
    const t = new Table(), a = new Player('Ann', 25), b = new Player('Ben', 70);
    t.visit(a);
    t.visit(b, 2500);
    t.start(a, b);
    expect([a.net.village, b.net.village]).toEqual([0, 1]);
    expect(t.until(() => a.net.tick >= 700 && b.net.tick >= 700, 90_000, play)).toBe(true);
    same(a, b);
    // The orders arrived, from both; the debug one was never sent.
    const kinds = a.net.turns.flat().map((e) => ('c' in e ? `${e.v} ${e.c.kind}` : ''));
    for (const k of ['moveUnits', 'pray', 'setBusy', 'spellCharge']) for (const v of [0, 1]) expect(kinds).toContain(`${v} ${k}`);
    expect(kinds.filter((k) => k.includes('fillSpells'))).toEqual([]);
    expect(a.world.units.busy[1]).toBeFalsy();

    // A short break: the connection is made again and the same match goes on.
    b.cut!();
    expect(t.until(() => b.net.tick >= 760 && b.net.canOrder && a.net.status[1] === 'playing', 20_000, play)).toBe(true);
    same(a, b);

    // Gone for longer than half a minute: the computer takes over, in every game on the same tick; then a refreshed page.
    b.session.done = true;
    b.cut!();
    expect(t.until(() => a.net.status[1] === 'ai', AI_TAKEOVER_MS + 5000, play)).toBe(true);
    t.until(() => false, 8000, play);
    expect(a.game!.rivals.map((r) => r.village)).toEqual([1]);
    t.visit(b, 1000);
    expect(t.until(() => b.game !== null && b.net.canOrder && a.net.status[1] === 'playing', 60_000, play)).toBe(true);
    const from = b.net.tick;
    expect(t.until(() => a.net.tick >= from + 200 && b.net.tick >= from + 200, 40_000, play)).toBe(true);
    expect(a.game!.rivals).toEqual([]);
    expect(b.game!.rivals).toEqual([]);
    same(a, b);
    expect(b.net.sums.filter(([k]) => k > from).length).toBeGreaterThanOrEqual(3);
  }, 180_000);

  it('a computer tribe plays the same in both games, and a world that differs is noticed', () => {
    const t = new Table(), a = new Player('Ann', 20), b = new Player('Ben', 40);
    t.visit(a);
    t.visit(b);
    t.until(() => a.session.slot >= 0 && b.session.slot >= 0, 3000);
    a.session.send({ t: 'setSlot', slot: 2, kind: 'ai', ai: LEVEL_WRATH });
    t.start(a, b, 'seed=3&pop=50&weather=2&wild=3');
    expect(t.until(() => a.net.tick >= 600 && b.net.tick >= 600, 70_000, play)).toBe(true);
    same(a, b);
    expect(a.game!.rivals.length).toBe(1);
    // (Step 299: Spirit's Wrath has its advantage online too, and no one else has.)
    const wrath = a.game!.rivals[0];
    expect(wrath.level).toBe(LEVEL_WRATH);
    for (const p of [a, b]) p.world.units.spells.tribes.forEach((t, v) => expect(t.pct).toBe(v === wrath.village ? WRATH_GIFT.manaPct : 100));
    expect(a.world.checksum()).toBe(a.net.tick === b.net.tick ? b.world.checksum() : a.world.checksum());
    b.world.units.byId(own(b)[0])!.hp -= 7;
    expect(t.until(() => !!a.net.desync && !!b.net.desync, 20_000)).toBe(true);
    const d = a.net.desync!;
    expect(d.tick % SUM_EVERY).toBe(0);
    expect(SECTION_NAMES.filter((_, k) => d.sums[0].sections[k] !== d.sums[1].sections[k])).toContain('people');
    const stopped = a.net.tick;
    t.until(() => false, 2000);
    expect(a.net.tick).toBe(stopped);
  }, 180_000);

  it('no order is lost: given while catching up, while the connection is gone, or on its way when it broke', () => {
    const t = new Table(), a = new Player('Ann', 20), b = new Player('Ben', 60);
    t.visit(a);
    t.visit(b);
    t.start(a, b);
    const plan = (p: Player, spell: number): void => { p.world.issue({ kind: 'spellCharge', village: p.net.village, spell, on: true }); };
    /** Ann's orders, as they came in the turns (known by the spell they name). */
    const plans = (p: Player): number[] => p.net.turns.flat().flatMap((e) => ('c' in e && e.v === 0 && e.c.kind === 'spellCharge' ? [e.c.spell as number] : []));
    // The first frames took so long that the match is seconds ahead: an order given right then (it used to vanish).
    const game = a.game!;
    a.game = null;
    t.until(() => false, 8000);
    a.game = game;
    a.net.replaying = true;
    plan(a, 1);
    expect(t.until(() => plans(b).length === 1, 3000)).toBe(true);
    // On its way when the connection breaks, and two more before it is back.
    plan(a, 2);
    a.cut!();
    plan(a, 3);
    t.until(() => false, 200);
    plan(a, 4);
    expect(t.until(() => plans(b).length === 4 && plans(a).length === 4, 10_000)).toBe(true);
    // During a pause: after it.
    b.net.pause(true);
    expect(t.until(() => !!a.net.paused, 1000)).toBe(true);
    plan(a, 5);
    t.until(() => false, 1000);
    b.net.pause(false);
    expect(t.until(() => plans(a).length === 5, 2000)).toBe(true);
    t.until(() => false, 30_000);
    expect(plans(a)).toEqual([1, 2, 3, 4, 5]);
    expect(plans(b)).toEqual([1, 2, 3, 4, 5]);
    same(a, b);
  }, 180_000);

  it('keeps orders to your own', () => {
    const w = new World(3);
    for (const v of [0, 1]) {
      w.issue({ kind: 'setupVillage', village: v, huts: 1, kin: 3, wood: 5 });
      w.issue({ kind: 'spawnCaller', village: v });
    }
    w.step();
    const ids = (v: number, type: number = KIN): number[] => w.units.list.filter((u) => u.village === v && u.type === type).map((u) => u.id);
    const mine = ids(0), theirs = ids(1), at = [...w.units.villagePos(0)] as [number, number, number];
    const ok = (c: Command): boolean => allowed(w, 0, c) !== null;
    expect(allowed(w, 0, { kind: 'moveUnits', ids: [...mine, ...theirs], target: at })).toEqual({ kind: 'moveUnits', ids: mine, target: at });
    expect(ok({ kind: 'stop', ids: theirs })).toBe(false);
    expect(ok({ kind: 'cast', id: ids(0, CALLER)[0], spell: 0, target: at })).toBe(true);
    expect(ok({ kind: 'cast', id: ids(1, CALLER)[0], spell: 0, target: at })).toBe(false);
    expect(ok({ kind: 'setBusy', village: 0, on: true })).toBe(true);
    expect(ok({ kind: 'setBusy', village: 1, on: true })).toBe(false);
    const hut = (v: number): number => w.buildings.list.find((b) => w.units.villageOfSite(b) === v)!.id;
    expect(ok({ kind: 'leaveHut', hut: hut(0) })).toBe(true);
    expect(ok({ kind: 'leaveHut', hut: hut(1) })).toBe(false);
    expect(ok({ kind: 'placeHut', village: 0, face: 0, i: 5, j: 5, facing: 0, ids: [] })).toBe(true);
    expect(ok({ kind: 'placeHut', village: 1, face: 0, i: 5, j: 5, facing: 0, ids: [] })).toBe(false);
    for (const kind of ['warp', 'heal', 'burn', 'clock', 'setupVillage', 'startMatch', 'blast', 'train', 'spawnKin']) expect(ok({ kind, ids: mine, village: 0, id: mine[0] } as unknown as Command)).toBe(false);
  });

  it('every order the interface gives may be given online', () => {
    const kinds = new Set<string>();
    for (const f of readdirSync('src/input')) for (const m of readFileSync(`src/input/${f}`, 'utf8').matchAll(/kind: '(\w+)'/g)) kinds.add(m[1]);
    expect(kinds.size).toBeGreaterThan(20);
    // (A new one goes into src/net/orders.ts, with whom it is for.)
    // The two left out belong to the test ranges and the debug keys.
    expect([...kinds].filter((k) => !isOrder(k)).sort()).toEqual(['fillSpells', 'spawnArmy']);
  });

  it('codes, links and relays', () => {
    expect(cleanCode(' ab-cde ')).toBe('ABCDE');
    expect(cleanCode('ABCD0')).toBeNull();
    // The lobby's settings reach the match in every player's address, whatever else was in it.
    const c = { ...readSetup(new URLSearchParams('')), seed: 77, pop: 150, fog: false, speed: 2, tribe: 3, level: 4 };
    const shared = { setup: sharedSetup(c), speed: 2 };
    expect(shared.setup).toMatch(/^[\w=&.%~-]{1,600}$/);
    expect(setupOf(shared)).toEqual({ ...c, tribe: 0, level: 2 });
    expect(settingsLine(shared)).toContain('Map 77');
    const start = { tribes: [{ slot: 0, village: 2, ai: null, name: 'Ann' }, { slot: 1, village: 0, ai: null, name: 'Ben' }], setup: shared.setup, speed: 2, build: '', proto: 1 };
    for (const [slot, tribe, rivals] of [[0, '2', '0'], [1, '0', '2']] as const) {
      const u = new URL(onlineMatchUrl('https://e.test/G/?join=ABCDE&seed=9&planet=4&land=x&pop=50&perf=1', start, slot, 'ABCDE'));
      const q = Object.fromEntries(u.searchParams);
      expect(q).toMatchObject({ seed: '77', pop: '150', fog: '0', tribe, rivals, online: 'ABCDE', start: 'match', perf: '1' });
      for (const k of ['join', 'planet', 'land', 'ais', 'speed']) expect(q).not.toHaveProperty(k);
      expect(lobbyUrl(u.href, 'ABCDE')).toBe('https://e.test/G/?perf=1&online=ABCDE');
    }
    expect(inviteLink('https://e.github.io/Game/?start=match&seed=4#x', 'ABCDE')).toBe('https://e.github.io/Game/?join=ABCDE');
    expect(relayUrl('')).toMatch(/^wss:/);
    expect(relayUrl('?relay=dev')).toBe('ws://localhost:8787');
    expect(relayUrl('?relay=wss://evil.example')).toBe(relayUrl(''));
  });
});
