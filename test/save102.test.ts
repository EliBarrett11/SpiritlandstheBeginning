/** Step 102: a saved match, replayed from the player's commands alone, is the same match and goes on the same. */
import { describe, expect, it } from 'vitest';
import { NORMAL, Rival } from '../src/ai/rival';
import { MatchRecorder, MatchReplay, type MatchRecord } from '../src/sim/record';
import { ALIVE, KIN } from '../src/sim/units';
import { World } from '../src/sim/world';

function game(): { w: World; rec: MatchRecorder; make: () => void; step: () => void } {
  const w = new World(3);
  const rec = new MatchRecorder(w);
  for (const v of [0, 1]) {
    w.issue({ kind: 'setupVillage', village: v, huts: 3, kin: 12, wood: 5 });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  let r: Rival | null = null;
  return { w, rec, make: () => rec.rivals(() => (r = new Rival(w, 1, NORMAL, 0))), step: () => { rec.rivals(() => r?.step()); w.step(); } };
}

/** A player who gives some orders now and then. */
function play(w: World): void {
  const own = w.units.list.filter((u) => u.village === 0 && u.type === KIN && u.state === ALIVE).map((u) => u.id);
  if (w.tick % 97 === 5) w.issue({ kind: 'moveUnits', ids: own.slice(0, 3), target: [...w.units.villagePos(1)] as [number, number, number] });
  if (w.tick % 97 === 6) w.issue({ kind: 'patrol', ids: own.slice(0, 2), target: [...w.units.villagePos(0)] as [number, number, number], queue: true });
  if (w.tick === 300) w.issue({ kind: 'workPlan', village: 0, woodPct: 50, keepFree: 3 });
}

describe('step 102: save and resume', () => {
  const a = game();
  a.step();
  a.step();
  a.rec.begin = a.w.tick;
  a.make();
  a.w.issue({ kind: 'startMatch', villages: [0, 1], popCap: 100, wild: 2, weather: 1 });
  while (a.w.tick < 1500) {
    play(a.w);
    a.step();
    if (a.w.tick % 400 === 0) a.rec.mark();
  }
  // Paused: an order given on the last tick waits for the next.
  a.w.issue({ kind: 'moveUnits', ids: a.w.units.list.filter((u) => u.village === 0).map((u) => u.id), target: [...a.w.units.villagePos(1)] as [number, number, number] });
  a.rec.mark();
  const saved = JSON.parse(a.rec.json()) as MatchRecord;

  it('replays to the same world, in pieces, refuses orders meanwhile, and goes on the same', () => {
    const b = game();
    const replay = new MatchReplay(b.w, saved, b.make, b.step);
    b.rec.restart();
    b.rec.begin = saved.begin;
    let n = 0;
    while (!replay.done) {
      let left = 100;
      replay.run(() => left-- <= 0);
      if (!replay.done) b.w.issue({ kind: 'stop', ids: [1, 2, 3] });
      n++;
    }
    expect(replay.differs).toBe(false);
    expect(n).toBeGreaterThan(10);
    expect(b.w.checksum()).toBe(a.w.checksum());
    for (let t = 0; t < 400; t++) {
      a.step();
      b.step();
    }
    expect(b.w.checksum()).toBe(a.w.checksum());
    // Saved again, it has the whole match in it once.
    expect((JSON.parse(b.rec.json()) as MatchRecord).cmds.length).toBe(saved.cmds.length);
  }, 60000);

  it('notices rules that changed', () => {
    const b = game();
    const marks = saved.marks.map((m, k) => (k === 1 ? [m[0], m[1] ^ 1] : m)) as MatchRecord['marks'];
    const replay = new MatchReplay(b.w, { ...saved, marks }, b.make, b.step);
    replay.run(() => false);
    expect(replay.differs).toBe(true);
    expect(b.w.tick).toBe(saved.marks[1][0]);
  }, 60000);
});
