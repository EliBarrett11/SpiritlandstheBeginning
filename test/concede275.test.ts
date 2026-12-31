/**
 * Step 275: a tribe can give the match up at any time, whoever it has left.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { ALIVE, KIN } from '../src/sim/units';
import { allowed } from '../src/net/orders';
import { MatchRecorder, MatchReplay, type MatchRecord } from '../src/sim/record';

const start = (villages: number[]): World => {
  const w = new World(1);
  for (const village of villages) w.issue({ kind: 'setupVillage', village, huts: 3, kin: 6, wood: 5 });
  w.issue({ kind: 'startMatch', villages });
  return w;
};
const run = (w: World, n: number): void => { for (let k = 0; k < n; k++) w.step(); };

describe('step 275: conceding', () => {
  it('between two tribes it ends the match, and the other wins', () => {
    const w = start([0, 1]);
    run(w, 30);
    w.issue({ kind: 'concede', village: 0 });
    run(w, 11);
    expect(w.units.list.some((u) => u.village === 0 && u.type === KIN && u.state === ALIVE)).toBe(true);
    expect(w.match.winner).toBe(1);
    expect(w.match.endedAt).toBeGreaterThan(30);
    expect(w.match.conceded).toEqual([0]);
  });

  it('among three the others play on', () => {
    const w = start([0, 1, 2]);
    run(w, 30);
    w.issue({ kind: 'concede', village: 1 });
    run(w, 40);
    expect(w.match.outAt[1]).toBe(31);
    expect(w.match.on).toBe(true);
    w.issue({ kind: 'concede', village: 1 });
    w.issue({ kind: 'concede', village: 3 });
    run(w, 1);
    expect(w.match.conceded).toEqual([1]);
    w.issue({ kind: 'concede', village: 2 });
    run(w, 11);
    expect(w.match.winner).toBe(0);
  });

  it('online a player can give up only their own tribe', () => {
    const w = start([0, 1]);
    run(w, 5);
    expect(allowed(w, 0, { kind: 'concede', village: 0 })).not.toBeNull();
    expect(allowed(w, 0, { kind: 'concede', village: 1 })).toBeNull();
  });

  it('a record with it plays the same again', () => {
    const w = new World(1);
    const rec = new MatchRecorder(w);
    rec.begin = 0;
    for (const village of [0, 1, 2]) w.issue({ kind: 'setupVillage', village, huts: 3, kin: 6, wood: 5 });
    w.issue({ kind: 'startMatch', villages: [0, 1, 2] });
    run(w, 30);
    w.issue({ kind: 'concede', village: 2 });
    run(w, 30);
    rec.mark();
    const w2 = new World(1);
    const back = new MatchReplay(w2, JSON.parse(rec.json()) as MatchRecord, () => {}, () => w2.step());
    back.run(() => false);
    expect(back.differs).toBe(false);
    expect(w2.match.conceded).toEqual([2]);
    expect(w2.checksum()).toBe(w.checksum());
  });
});
