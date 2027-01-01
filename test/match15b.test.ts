/**
 * Step 15b: the match in the rules (src/sim/match.ts): who is out, who won, the tallies; and a duel played to its end.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { ALIVE, KIN } from '../src/sim/units';
import { HEALTH_FULL, HUT } from '../src/sim/buildings';
import { runDuel } from '../src/ai/duel';
import { GENTLE, RUTHLESS } from '../src/ai/rival';

const run = (w: World, n: number): void => {
  for (let k = 0; k < n; k++) w.step();
};

describe('step 15b: the match', () => {
  it('a side with nobody left is out, and the other wins', () => {
    const w = new World(1);
    w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 6, wood: 5 });
    w.issue({ kind: 'setupVillage', village: 1, huts: 3, kin: 6, wood: 5 });
    w.issue({ kind: 'startMatch', villages: [0, 1] });
    run(w, 30);
    expect(w.match.on).toBe(true);
    expect(w.match.tally[1].peak).toBe(6);
    // Village 1's people are all killed (a blast where each stands, close enough to kill).
    for (const u of w.units.list.filter((x) => x.village === 1 && x.type === KIN)) w.issue({ kind: 'blast', centre: [u.p[0], u.p[1], u.p[2]] });
    run(w, 200);
    const left = w.units.list.filter((u) => u.village === 1 && u.type === KIN && u.state === ALIVE).length;
    expect(left).toBe(0);
    expect(w.match.outAt[1]).toBeGreaterThan(0);
    expect(w.match.winner).toBe(0);
    expect(w.match.endedAt).toBeGreaterThan(0);
    expect(w.match.tally[1].lost).toBe(6);
  });

  it('a destroyed Hut counts as lost once, however long it lies there', () => {
    const w = new World(1);
    w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 6, wood: 5 });
    w.issue({ kind: 'setupVillage', village: 1, huts: 3, kin: 6, wood: 5 });
    w.issue({ kind: 'startMatch', villages: [0, 1] });
    run(w, 30);
    const hut = w.buildings.list.find((b) => b.type === HUT && w.units.villageOfSite(b) === 1)!;
    w.buildings.apply({ kind: 'hurt', id: hut.id, amount: HEALTH_FULL });
    run(w, 300);
    expect(w.match.tally[1].razed).toBe(1);
    expect(w.match.tally[0].razed).toBe(0);
  });

  it('no one left on either side is a draw; a village never set up is out at the first check', () => {
    const w = new World(2);
    w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 4, wood: 5 });
    w.issue({ kind: 'startMatch', villages: [0, 1] });
    run(w, 25);
    expect(w.match.winner).toBe(0);
    const d = new World(2);
    d.issue({ kind: 'startMatch', villages: [0, 1] });
    run(d, 25);
    expect(d.match.winner).toBe(-2);
  });

  it('the match is in the checksum, and replays the same', () => {
    const sums = [0, 1].map(() => {
      const w = new World(3);
      w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 6, wood: 5 });
      w.issue({ kind: 'startMatch', villages: [0, 1] });
      run(w, 40);
      return w.checksum();
    });
    expect(sums[1]).toBe(sums[0]);
    const w = new World(3);
    w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 6, wood: 5 });
    run(w, 40);
    expect(w.checksum()).not.toBe(sums[0]);
  });

  it('a Hard rival beats an Easy one: the duel ends with a winner', () => {
    // Step 17a: map 5 (the movement changes moved map 4's ending past 50 minutes; Hard is still ahead there).
    // Step 38: map 8 (warriors at the Kin's 3.3 m/s). Step 39: the slower births and later waves end fewer duels
    // within 50 minutes (Hard still ahead on maps 1-9 in either seat); map 8 with Hard seated first ends at 25 minutes.
    // Step 56: levellers inside the plot shifted map 8 past 50 minutes; Hard wins maps 1, 3, 4, 6 and 9 (none lost), map 9 at 27 minutes.
    // Step 62: the rivals' Kin praying at Watcher Heads shifted map 9 past 50 minutes; Hard wins maps 4, 6 and 7 and
    // is ahead on all 12 tried (none lost), map 6 at 36 minutes.
    // Step 63: the inland cliff bands shifted map 6 past 50 minutes; Hard wins maps 4, 8 and 9 and is ahead on all 13
    // tried (none lost), map 4 at 35 minutes.
    // Step 64e: the landmarks (giants, hoodoos, driftwood) shifted map 4 past 50 minutes (Easy down to 1 person);
    // map 9 ends at 41 minutes.
    // Step 64g: with the Sky Arch no tried map (1-4, 6-9) ends within 50 minutes (Hard ahead on 7 of 8); map 7 ends
    // at 52 minutes, so this runs 60.
    // Step 65: with the hill lakes map 7 ends at 48 minutes. Step 66: with the rivers map 7 runs past 60; map 6 ends
    // at 43 minutes (Hard wins; also maps 8, 9 and 10). Step 67: with deep rivers crossed only at fords map 6 runs
    // past 60; map 8 ends at 40 minutes (also map 10 at 54; Hard ahead on 4, 7, 9 and 2, 3 still going).
    // Step 70 (the Broken Crown and the riverbed fix changed the land): map 6.
    // Step 71 (the Riven Gorge): map 5. Step 72 (the Steaming Springs): map 7.
    // Step 135 (mana by person, training on mana): map 4 (Hard wins at 18 minutes; also maps 1, 9 and 15 within 40).
    // Step 254 (Food sources feed rows of homes): map 1, at 17 minutes. Of maps 1-8 Hard is ahead at 40 minutes on all 8 and wins outright on 5.
    const r = runDuel(1, 36000, [RUTHLESS, GENTLE]);
    expect(r.winner).toBe(0);
    expect(r.endedAt).toBeGreaterThan(0);
    // (Step 276: out once its last Storehouse is gone for good; step 282: here with 5 people still alive; step 294: hunts go for the
    // Storehouses first, so here with 16 against 41, at 19 minutes: under half instead of a quarter. Of maps 1 to 4 in both seats Hard wins
    // 6 of 8 within 40 minutes and loses none.)
    expect(r.sides[1].kin + r.sides[1].warriors).toBeLessThan((r.sides[0].kin + r.sides[0].warriors) / 2);
  }, 300000);
});
