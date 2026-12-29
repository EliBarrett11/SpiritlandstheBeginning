/**
 * Step 7b2: village life in the rules. Shares of strolling, talking and standing; idle Kin stay in their friendly
 * area; orders and tasks always jog; the heading turns calmly; a Kin standing in a crowd doesn't jitter.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { ACT_IDLE, ACT_STROLL, ACT_TALK, ORDER_NONE, ORDER_TASK, ORDER_WANDER, Q, RUNNING, UNIT_RULES, WALKING, unitsFromCm } from '../src/sim/units';
import { isqrt } from '../src/sim/cube';

const cm = (units: number): number => (units * 100) / unitsFromCm(100);
const dist = (a: readonly number[], b: readonly number[]): number => isqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);

describe('Village life (step 7b2)', () => {
  it('over 2 minutes about 20-25 % stroll, 35-45 % talk, the rest stand; idle Kin never leave the friendly area', () => {
    const w = new World(1);
    w.issue({ kind: 'spawnKin', village: 0, count: 100, wander: true });
    const U = w.units;
    let lo = [1, 1, 1], hi = [0, 0, 0];
    const sum = [0, 0, 0];
    let samples = 0, outside = 0, groupSizes = new Map<number, number>(), chats = 0;
    const seenGroups = new Set<number>();
    for (let t = 0; t < 1400; t++) {
      w.step();
      for (const u of U.list) {
        if (u.order !== ORDER_WANDER) continue;
        if (U.safe[u.point] !== u.village) outside++;
      }
      if (t < 200 || t % 10) continue; // 20 s to settle, then every second for 2 minutes
      const c = U.lifeShares();
      const n = c[0] + c[1] + c[2];
      for (let a = 0; a < 3; a++) {
        lo[a] = Math.min(lo[a], c[a] / n);
        hi[a] = Math.max(hi[a], c[a] / n);
        sum[a] += c[a] / n;
      }
      samples++;
      for (const g of U.groups.values()) {
        if (seenGroups.has(g.id)) continue;
        seenGroups.add(g.id);
        groupSizes.set(g.members.length, (groupSizes.get(g.members.length) ?? 0) + 1);
        if (g.members.length === 2) chats++;
      }
    }
    const pc = (x: number): string => (x * 100).toFixed(1);
    console.log(`village life, 100 Kin, 2 minutes: standing ${pc(lo[0])}-${pc(hi[0])} % (mean ${pc(sum[0] / samples)}), strolling ${pc(lo[1])}-${pc(hi[1])} % (mean ${pc(sum[1] / samples)}), talking ${pc(lo[2])}-${pc(hi[2])} % (mean ${pc(sum[2] / samples)}); ${seenGroups.size} talk groups formed, sizes ${[...groupSizes].sort().map(([k, v]) => `${k}: ${v}`).join(', ')}; ${outside} Kin-ticks outside the friendly area`);
    expect(lo[ACT_STROLL]).toBeGreaterThanOrEqual(0.2);
    expect(hi[ACT_STROLL]).toBeLessThanOrEqual(0.25);
    expect(lo[ACT_TALK]).toBeGreaterThanOrEqual(0.35);
    expect(hi[ACT_TALK]).toBeLessThanOrEqual(0.45);
    expect(lo[ACT_IDLE]).toBeGreaterThan(0.25);
    expect(outside).toBe(0);
    // Pairs and groups of 3-5 both happen.
    expect(groupSizes.get(2) ?? 0).toBeGreaterThan(0);
    expect([3, 4, 5].reduce((a, k) => a + (groupSizes.get(k) ?? 0), 0)).toBeGreaterThan(0);
    void chats;
  });

  it('talk groups stand in a loose ring, 1.2-1.8 m between neighbours, and take turns to speak', () => {
    const w = new World(1);
    w.issue({ kind: 'spawnKin', village: 0, count: 100, wander: true });
    const U = w.units;
    let rings = 0, worstGap = 0, minGap = Infinity, inBand = 0, gaps = 0;
    const speakersSeen = new Map<number, Set<number>>();
    for (let t = 0; t < 900; t++) {
      w.step();
      for (const g of U.groups.values()) {
        const s = speakersSeen.get(g.id) ?? new Set<number>();
        s.add(g.speaker);
        speakersSeen.set(g.id, s);
        if (g.members.some((m) => m.walking) || t % 20) continue;
        // Neighbours round the ring: each member's nearest other member.
        for (const m of g.members) {
          const d = Math.min(...g.members.filter((o) => o !== m).map((o) => cm(dist(o.p, m.p))));
          worstGap = Math.max(worstGap, d);
          gaps++;
          if (d >= 110 && d <= 190) inBand++;
          minGap = Math.min(minGap, d);
        }
        rings++;
      }
    }
    const turns = [...speakersSeen.values()].filter((s) => s.size > 1).length;
    console.log(`${rings} settled rings checked: nearest neighbour ${minGap.toFixed(0)}-${worstGap.toFixed(0)} cm, ${((inBand / gaps) * 100).toFixed(1)} % within 1.1-1.9 m; ${turns} of ${speakersSeen.size} groups changed speaker`);
    expect(rings).toBeGreaterThan(20);
    // Bodies 60 cm, a ring of 2-5 at 1.3-1.4 m chords. Now and then a member can't quite reach its place (a stone or
    // someone standing there): 95 % within 1.1-1.9 m, and never closer than 80 cm or further than 2.5 m.
    expect(inBand / gaps).toBeGreaterThan(0.95);
    expect(minGap).toBeGreaterThan(80);
    expect(worstGap).toBeLessThan(250);
    expect(turns).toBeGreaterThan(0);
  });

  it('orders and task trips always jog; village life never does', () => {
    const w = new World(2);
    w.issue({ kind: 'spawnKin', village: 0, count: 60, wander: true });
    const U = w.units;
    for (let t = 0; t < 100; t++) w.step();
    const ids = U.list.slice(0, 6).map((u) => u.id);
    w.issue({ kind: 'moveUnits', ids, target: U.villagePos(0) });
    w.issue({ kind: 'taskRun', ids: [U.list[10].id, U.list[11].id] });
    let lifeRunning = 0, orderedWalking = 0, taskBack = 0;
    for (let t = 0; t < 400; t++) {
      w.step();
      for (const u of U.list) {
        if (u.order === ORDER_WANDER && u.action === RUNNING) lifeRunning++;
        if ((u.order !== ORDER_WANDER && u.order !== ORDER_NONE) && u.action === WALKING) orderedWalking++;
      }
    }
    for (const u of [U.list[10], U.list[11]]) if (u.order === ORDER_WANDER) taskBack++;
    expect(U.list.filter((u) => u.order === ORDER_TASK).length).toBe(0);
    expect(lifeRunning).toBe(0);
    expect(orderedWalking).toBe(0);
    expect(taskBack).toBe(2);
  });

  it('the heading turns at most 20 degrees a tick, and a Kin standing in a crowd does not jitter', () => {
    const w = new World(3);
    // A standing crowd, then a group sent through it.
    w.issue({ kind: 'spawnKin', village: 1, count: 80 });
    w.step();
    const U = w.units;
    const centre = U.villagePos(1);
    const movers = U.list.slice(60).map((u) => u.id);
    const standers = U.list.slice(0, 60);
    const far = U.list.reduce((a, u) => (dist(u.p, centre) > dist(a.p, centre) ? u : a));
    const across = [0, 1, 2].map((k) => 2 * centre[k] - far.p[k]) as [number, number, number];
    w.issue({ kind: 'moveUnits', ids: movers, target: across });
    let worstTurn = Q * Q, reversals = 0, standerTurns = 0;
    const last = new Map<number, number[]>();
    const lastMove = new Map<number, number[]>();
    for (let t = 0; t < 300; t++) {
      const before = U.list.map((u) => [...u.h]);
      const pos = U.list.map((u) => [...u.p]);
      w.step();
      U.list.forEach((u, i) => {
        const c = before[i][0] * u.h[0] + before[i][1] * u.h[1] + before[i][2] * u.h[2];
        const l = isqrt(before[i][0] ** 2 + before[i][1] ** 2 + before[i][2] ** 2) * isqrt(u.h[0] ** 2 + u.h[1] ** 2 + u.h[2] ** 2);
        worstTurn = Math.min(worstTurn, Math.trunc((c * Q * Q) / Math.max(1, l)));
        if (standers.includes(u) && c < l - 2) standerTurns++;
        const mv = [u.p[0] - pos[i][0], u.p[1] - pos[i][1], u.p[2] - pos[i][2]];
        if (standers.includes(u) && (mv[0] || mv[1] || mv[2])) {
          const prev = lastMove.get(u.id);
          if (prev && prev[0] * mv[0] + prev[1] * mv[1] + prev[2] * mv[2] < 0) reversals++;
          lastMove.set(u.id, mv);
        }
      });
      void last;
    }
    const worstDeg = (Math.acos(worstTurn / (Q * Q)) * 180) / Math.PI;
    console.log(`turning: at most ${worstDeg.toFixed(1)} degrees in a tick; standing crowd: ${reversals} back-and-forth steps, ${standerTurns} turns, over 30 s`);
    // 20 degrees, plus up to 2 for the integer rounding of a turn and its putting back onto the sphere (most when
    // turning right about: step 230 met 21.9).
    expect(worstTurn).toBeGreaterThanOrEqual((UNIT_RULES.turnCos - 13) * Q);
    expect(standerTurns).toBe(0);
    // A pressed Kin steps aside, and back at most a few times in 30 s (not every tick).
    expect(reversals).toBeLessThan(standers.length);
  });
});
