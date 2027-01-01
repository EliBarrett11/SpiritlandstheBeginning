import { describe, expect, it } from 'vitest';
import { GENTLE, NOTICE, RIVAL, RUTHLESS, WRATH } from '../src/ai/rival';
import { LEVEL_KEYS, LEVEL_NAMES, LEVEL_NORMAL, LEVEL_WORDS, LEVEL_WRATH, WRATH_GIFT } from '../src/sim/matchOptions';
import { CALLER } from '../src/sim/units';
import { World } from '../src/sim/world';
import { levelOf, readSetup, rivalStart, startOf } from '../src/ui/matchSetup';

describe('six difficulties (step 298)', () => {
  it('each has a name, a key and a line, and the address finds it', () => {
    for (const list of [LEVEL_KEYS, LEVEL_WORDS, RIVAL, NOTICE]) expect(list.length).toBe(LEVEL_NAMES.length);
    LEVEL_KEYS.forEach((k, n) => expect(readSetup(new URLSearchParams(`ai=${k}`)).level).toBe(n));
    expect(levelOf(null)).toBe(LEVEL_NORMAL);
    expect(levelOf('nonsense')).toBe(LEVEL_NORMAL);
    expect(LEVEL_WRATH).toBe(WRATH);
  });

  it('each step up is harder, and none is quicker than a player can be', () => {
    for (let l = GENTLE; l < RUTHLESS; l++) {
      const a = RIVAL[l], b = RIVAL[l + 1];
      for (const k of ['thinkTicks', 'firstWave', 'waveEvery', 'outnumbered'] as const) expect(b[k], `${k} ${l}`).toBeLessThan(a[k]);
      for (const k of ['waveMax', 'armyPct', 'armyMax', 'maxHuts', 'freeHomes', 'careful'] as const) expect(b[k], `${k} ${l}`).toBeGreaterThan(a[k]);
      expect(b.spells.length).toBeGreaterThan(a.spells.length);
      for (let n = 0; n < 3; n++) expect(b.look[n]).toBeGreaterThan(a.look[n]);
    }
    for (const t of RIVAL) expect(t.thinkTicks).toBeGreaterThanOrEqual(10);
    for (const t of NOTICE) expect(t).toBeGreaterThanOrEqual(10);
  });

  it("only Spirit's Wrath has an advantage, and it plays as Ruthless does", () => {
    for (let l = 0; l < WRATH; l++) expect(rivalStart(1, 0, l)).toEqual(startOf(1, 0));
    const plain = startOf(1, 0);
    expect(rivalStart(1, 0, WRATH)).toEqual({ ...plain, kin: plain.kin + WRATH_GIFT.kin, wood: plain.wood + WRATH_GIFT.wood });
    expect(RIVAL[WRATH]).toEqual(RIVAL[RUTHLESS]);
  });

  it('a gifted tribe makes its mana faster, the other does not', () => {
    const w = new World(1);
    for (const v of [0, 1]) {
      w.issue(startOf(v, 0));
      w.issue({ kind: 'spawnCaller', village: v });
    }
    w.issue({ kind: 'startMatch', villages: [0, 1], gifted: [1] });
    for (let t = 0; t < 12; t++) w.step();
    expect(w.units.list.filter((u) => u.type === CALLER).length).toBe(2);
    const [a, b] = w.units.spells.tribes, was = (T: typeof a): number => (T.income * 100) / T.pct;
    expect([a.pct, b.pct]).toEqual([100, WRATH_GIFT.manaPct]);
    expect(Math.abs(was(a) - was(b))).toBeLessThan(was(a) / 10);
    expect(b.income).toBeGreaterThan(a.income);
  }, 60000);
});
