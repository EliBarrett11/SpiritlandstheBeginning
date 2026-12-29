/**
 * Step 217 (Elliott 2026-12-29: the Watcher Heads "can't be easily selected to worship with any units"): anyone of a
 * tribe's can pray at a Watcher Head; warriors there get up to fight and kneel again; what floats over a head and the Hall.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { ALIVE, CALLER, DO_PRAY, ORDER_ACT, ORDER_NONE, ROLE_EMBER, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD, ROLE_SINGER, type Unit } from '../src/sim/units';
import { hallMark, headMark, walkTo } from '../src/ui/markInfo';

const at = (p: readonly number[]): [number, number, number] => [p[0], p[1], p[2]];
function spawn(w: World, v: number, p: readonly number[], role: number, n: number): Unit[] {
  const before = new Set(w.units.list.map((u) => u.id));
  w.issue({ kind: 'spawnAt', village: v, target: at(p), count: n, role });
  w.step();
  w.step();
  return w.units.list.filter((u) => !before.has(u.id));
}
const run = (w: World, n: number): void => { for (let k = 0; k < n; k++) w.step(); };
const kneels = (u: Unit): boolean => u.state === ALIVE && u.order === ORDER_ACT && u.act === DO_PRAY && u.acting;

describe('step 217: anyone can pray at a Watcher Head', () => {
  it('every kind of warrior and the Spiritcaller kneel there and count', () => {
    const w = new World(1);
    const h = w.units.heads.list[0];
    w.issue({ kind: 'spawnCaller', village: 0 });
    run(w, 2);
    const her = w.units.list.find((u) => u.type === CALLER)!;
    const us = [ROLE_KIN, ROLE_SHIELD, ROLE_EMBER, ROLE_SINGER, ROLE_SHADE].flatMap((r) => spawn(w, 0, h.p, r, 1));
    expect(us.length).toBe(5);
    w.issue({ kind: 'warp', ids: [her.id], target: at(us[0].p) });
    w.issue({ kind: 'worship', ids: [...us.map((u) => u.id), her.id], head: h.id });
    run(w, 80);
    for (const u of [...us, her]) expect(kneels(u), `role ${u.role}`).toBe(true);
    expect(h.praying[0]).toBe(6);
    // The head falls asleep: warriors and the Spiritcaller stand there, ready for orders.
    let t = 0;
    while (w.units.heads.awake(h) && t++ < 3000) w.step();
    run(w, 2);
    for (const u of [...us.slice(1), her]) expect(u.order).toBe(ORDER_NONE);
  });

  it('a warrior at prayer gets up for an enemy that comes near, and goes back to it after', () => {
    const w = new World(1);
    const h = w.units.heads.list[0];
    const us = spawn(w, 0, h.p, ROLE_SHIELD, 4);
    w.issue({ kind: 'worship', ids: us.map((u) => u.id), head: h.id });
    run(w, 80);
    expect(us.every(kneels)).toBe(true);
    const foe = spawn(w, 1, us[0].p, ROLE_KIN, 1)[0];
    let fought = false;
    for (let k = 0; k < 600 && foe.state === ALIVE; k++) {
      w.step();
      if (us.some((u) => u.foeU === foe.id)) fought = true;
    }
    expect(fought).toBe(true);
    if (foe.state === ALIVE) w.issue({ kind: 'despawn', ids: [foe.id] });
    run(w, 200);
    expect(us.filter((u) => u.state === ALIVE).every(kneels)).toBe(true);
  });
});

describe('step 217: what floats over the ancient sites', () => {
  it('a head tells its spell, who prays, how long, and when it wakes', () => {
    const w = new World(1);
    const h = w.units.heads.list[0];
    const before = headMark(w, 0, h, true);
    expect(before.title).toBe('Watcher Head');
    expect(before.left?.v).toBe('0 of 10');
    expect(before.pips?.on).toBe(3);
    const us = spawn(w, 0, h.p, ROLE_KIN, 5);
    w.issue({ kind: 'worship', ids: us.map((u) => u.id), head: h.id });
    run(w, 80);
    const now = headMark(w, 0, h, true);
    expect(now.left?.v).toBe('5 of 10');
    expect(now.ring!.part).toBeGreaterThan(0);
    expect(now.actions?.map((a) => a.id)).toContain('headback');
    // Out of sight, nothing of what goes on there is told.
    expect(headMark(w, 1, h, false).left).toBeUndefined();
    const foes = spawn(w, 1, h.p, ROLE_KIN, 2);
    w.issue({ kind: 'worship', ids: foes.map((u) => u.id), head: h.id });
    run(w, 80);
    expect(headMark(w, 0, h, true).tone).toBe('bad');
  });

  it('the Hall says whose it is to use, and that its rock cannot be walked up', () => {
    const w = new World(1);
    const H = w.units.hall!;
    expect(hallMark(w, 0, H, true).actions?.length).toBe(1);
    w.issue({ kind: 'spawnCaller', village: 0 });
    run(w, 2);
    const her = w.units.list.find((u) => u.type === CALLER)!;
    expect(walkTo(w, H.point)[her.point]).toBe(0);
    H.used[0] = true;
    expect(hallMark(w, 0, H, true).foot).toContain('blessed');
    expect(hallMark(w, 0, H, true).actions?.length ?? 0).toBe(0);
  });
});
