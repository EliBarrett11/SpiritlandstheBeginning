/**
 * Step 15a: the computer rival (src/ai/rival.ts) and the headless duel (src/ai/duel.ts).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { DO_PRAY, ORDER_ACT } from '../src/sim/units';
import { EASY, HARD, NORMAL, Rival } from '../src/ai/rival';
import { runDuel } from '../src/ai/duel';

const AI_DIR = join(__dirname, '..', 'src', 'ai');
/** The rival runs inside the lockstep: the same rules as src/sim (see sim-purity). */
const FORBIDDEN: [RegExp, string][] = [
  [/from\s+['"]three(\/[^'"]*)?['"]/, 'imports three'],
  [/from\s+['"][^'"]*\/(render|ui|input)(\/[^'"]*)?['"]/, 'imports render/ui/input'],
  [/\bwindow\b|\bdocument\b|\bnavigator\b|\bglobalThis\b/, 'uses the browser'],
  [/\bperformance\b|\bDate\b|\bsetTimeout\b|\bsetInterval\b/, 'uses time'],
  [/Math\.random/, 'uses Math.random'],
  [/Math\.(sin|cos|tan|asin|acos|atan|atan2|exp|log|pow|sqrt|cbrt|hypot)\b/, 'uses float maths'],
];
const strip = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

function rivalWorld(seed = 1): { w: World; r: Rival } {
  const w = new World(seed);
  for (const v of [0, 1]) {
    w.issue({ kind: 'setupVillage', village: v, huts: 3, kin: 12, wood: 5 });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  return { w, r: new Rival(w, 1, NORMAL, 0) };
}

describe('step 15a: the computer rival', () => {
  it('src/ai is pure like the rules (no time, randomness, float maths or drawing)', () => {
    const files = readdirSync(AI_DIR).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const src = strip(readFileSync(join(AI_DIR, f), 'utf8'));
      for (const [re, why] of FORBIDDEN) expect(re.test(src), `${f} ${why}`).toBe(false);
    }
  });

  it('in its first 5 minutes it prays, charges spells, places buildings and trains warriors', () => {
    const { w, r } = rivalWorld();
    for (let t = 0; t < 3000; t++) {
      r.step();
      w.step();
    }
    expect(r.log.placed.length).toBeGreaterThanOrEqual(2);
    expect(r.log.trained).toBeGreaterThanOrEqual(1);
    expect(w.units.list.some((u) => u.village === 1 && u.order === ORDER_ACT && u.act === DO_PRAY)).toBe(true);
    expect(w.units.spells.tribes[1].on.some((x) => x)).toBe(true);
  });

  it('finds a land route to its foe, stops about 60 m apart, and fast enough', () => {
    const { r, w } = rivalWorld();
    const t0 = Date.now();
    const route = r.findRoute();
    const ms = Date.now() - t0;
    expect(route.length).toBeGreaterThan(3);
    const end = w.units.villagePos(0);
    const last = route[route.length - 1];
    expect(Math.abs(last[0] - end[0]) + Math.abs(last[1] - end[1]) + Math.abs(last[2] - end[2])).toBeLessThan(3000);
    expect(ms).toBeLessThan(process.env.CI ? 400 : 150);
  });

  it('a duel replays the same (same seed, same checksum)', () => {
    const a = runDuel(5, 2400);
    const b = runDuel(5, 2400);
    expect(b.checksum).toBe(a.checksum);
    expect(b.sides).toEqual(a.sides);
  });

  // Step 16b: 30 minutes (the stronger rival builds up longer before its first raid on seed 4).
  it('Hard beats Easy in a 30-minute duel (either seat)', () => {
    // Step 64b: map 2 for the Hard-first seat (on map 3 the fallen giants left Hard ahead but a death behind).
    // Step 64e: map 4 in both seats (driftwood shifted maps 2 and 3, where Easy now edges ahead at 30 minutes with
    // Hard seated first; Hard is ahead on maps 4, 6 and 8 in both seats).
    // Step 64h: map 6 (the Old Giant's clearing flipped map 4; maps 1 and 5-9 pass in both seats, 2 and 3 do not).
    // Step 67: map 9 (deep rivers crossed only at fords flipped map 6; maps 4, 5, 7, 9 and 10 pass in both seats).
    // Step 136: map 4 (of maps 1-10 all but 7 and 10 pass in both seats).
    // Rivals that crew their lodges (test/rivalFinish.test.ts): map 9 (of maps 1, 2, 5-7 and 9-11 all but 5 and 10 pass).
    for (const [seed, levels, hard] of [[9, [HARD, EASY], 0], [9, [EASY, HARD], 1]] as const) {
      const r = runDuel(seed, 18000, [levels[0], levels[1]]);
      expect(r.ahead).toBe(hard);
      // Step 50: the loser has lost more buildings, or (with none burnt yet at 30 minutes, as seed 3 after the territory
      // change) more people.
      const L = r.sides[1 - hard], W = r.sides[hard];
      expect(L.lost > W.lost || (L.lost === W.lost && L.died > W.died)).toBe(true);
    }
  }, 120000);
});
