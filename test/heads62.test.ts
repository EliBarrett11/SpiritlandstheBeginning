/**
 * Step 62: Watcher Heads (Elliott's design): Kin pray at a head for ONE charge of the spell it shows; the time depends
 * on the spell's power; two tribes praying at once stall it; after 3 spells it sleeps 8 minutes, then wakes with 3 new.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { isqrt, pointIndex } from '../src/sim/cube';
import { ALIVE, DO_PRAY, ORDER_ACT, ROLE_KIN, unitsFromCm, type Unit } from '../src/sim/units';
import { HEAD_RULES, prayerNeed } from '../src/sim/heads';
import { giftMana, isGreat, LIVE_SPELLS, SPELL_BOLT, SPELL_MOUNTAIN } from '../src/sim/spells';

type V = [number, number, number];
const dist = (a: readonly number[], b: readonly number[]): number => isqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);

function spawn(w: World, v: number, at: readonly number[], n: number): Unit[] {
  const before = new Set(w.units.list.map((u) => u.id));
  w.issue({ kind: 'spawnAt', village: v, target: [at[0], at[1], at[2]] as V, count: n, role: ROLE_KIN });
  w.step();
  return w.units.list.filter((u) => !before.has(u.id));
}
const kneeling = (us: Unit[]): number => us.filter((u) => u.state === ALIVE && u.order === ORDER_ACT && u.act === DO_PRAY && u.acting).length;

describe('step 62: Watcher Heads', () => {
  it('stand between every pair of village sites, away from the villages, each offering 3 different live spells', () => {
    for (const seed of [1, 2, 3]) {
      const w = new World(seed);
      const H = w.units.heads;
      expect(H.list.length).toBeGreaterThanOrEqual(4);
      const g = w.units.graph;
      for (const h of H.list) {
        for (const c of w.terrain.villages) {
          const id = g.idOf[c.face][pointIndex(c.i, c.j)];
          expect(dist(h.p, [g.pos[id * 3], g.pos[id * 3 + 1], g.pos[id * 3 + 2]])).toBeGreaterThan(unitsFromCm(HEAD_RULES.awayFromVillageCm) - 1);
        }
        expect(new Set(h.spells).size).toBe(3);
        for (const s of h.spells) expect(LIVE_SPELLS).toContain(s);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        expect((w.units as any).heightAt(h.point)).toBeGreaterThanOrEqual(150);
      }
    }
  });

  it('needs more prayer for what is worth more (5 Kin: ~22 s Spirit Bolt, 115 s a quarter of a Fire Mountain)', () => {
    expect(prayerNeed(SPELL_BOLT) / (HEAD_RULES.refKin * 10)).toBeGreaterThanOrEqual(21);
    expect(prayerNeed(SPELL_BOLT) / (HEAD_RULES.refKin * 10)).toBeLessThanOrEqual(23);
    expect(prayerNeed(SPELL_MOUNTAIN) / (HEAD_RULES.refKin * 10)).toBe(115);
  });

  it('gives one charge per prayer, 3 spells, then sleeps 8 minutes and wakes with new ones', () => {
    const w = new World(1);
    const h = w.units.heads.list[0];
    const kin = spawn(w, 0, h.p, 8);
    w.issue({ kind: 'worship', ids: kin.map((u) => u.id), head: h.id });
    const T = w.units.spells.tribes[0];
    const first = [...h.spells];
    const before = first.map((s) => T.charges[s]);
    let t = 0;
    while (w.units.heads.awake(h) && t++ < 3000) w.step();
    expect(w.units.heads.awake(h)).toBe(false);
    first.forEach((s, k) => (isGreat(s) ? expect(T.stored[s]).toBe(giftMana(s) * 1000) : expect(T.charges[s]).toBe(before[k] + 1)));
    // The three took about their prayer time with 8 Kin (plus the walk and kneel).
    const need = first.reduce((n, s) => n + prayerNeed(s), 0) / 8;
    expect(t).toBeGreaterThan(need);
    expect(t).toBeLessThan(need + 200);
    // Its Kin stand up and go home; a new order to pray there is refused while it sleeps.
    for (let k = 0; k < 5; k++) w.step();
    expect(kneeling(kin)).toBe(0);
    w.issue({ kind: 'worship', ids: kin.map((u) => u.id), head: h.id });
    w.step();
    expect(kin.filter((u) => u.order === ORDER_ACT && u.act === DO_PRAY).length).toBe(0);
    // 8 minutes on it wakes with 3 new spells.
    const wake = h.sleepUntil;
    while (w.tick < wake + HEAD_RULES.every) w.step();
    expect(w.units.heads.awake(h)).toBe(true);
    expect(h.wakes).toBe(1);
    expect(h.spells.join()).not.toBe(first.join());
  });

  it('fills for no one while two tribes pray at it', () => {
    const w = new World(1);
    const h = w.units.heads.list[0];
    const a = spawn(w, 0, h.p, 5), b = spawn(w, 1, h.p, 5);
    w.issue({ kind: 'worship', ids: a.map((u) => u.id), head: h.id });
    w.issue({ kind: 'worship', ids: b.map((u) => u.id), head: h.id });
    for (let k = 0; k < 150; k++) w.step();
    expect(kneeling(a)).toBeGreaterThan(0);
    expect(kneeling(b)).toBeGreaterThan(0);
    expect(h.progress[0]).toBe(0);
    expect(h.progress[1]).toBe(0);
    // One side leaves: the other's prayer starts to fill.
    w.issue({ kind: 'stop', ids: b.map((u) => u.id) });
    for (let k = 0; k < 20; k++) w.step();
    expect(h.progress[0]).toBeGreaterThan(0);
    expect(h.progress[1]).toBe(0);
  });
});

describe('step 62: the computer rival and the Watcher Heads', () => {
  it('sends spare Kin to pray at a head it can walk to', async () => {
    const { Rival, NORMAL } = await import('../src/ai/rival');
    const w = new World(1);
    for (const v of [0, 1]) {
      w.issue({ kind: 'setupVillage', village: v, huts: 3, kin: 24, wood: 5 });
      w.issue({ kind: 'spawnCaller', village: v });
    }
    const r = new Rival(w, 1, NORMAL, 0);
    let most = 0;
    for (let k = 0; k < 1800; k++) {
      r.step();
      w.step();
      const at = w.units.list.filter((u) => u.village === 1 && u.order === ORDER_ACT && u.act === DO_PRAY && u.actId >= HEAD_RULES.idBase);
      most = Math.max(most, at.length);
    }
    expect(most).toBeGreaterThanOrEqual(3);
    expect(w.units.heads.list.some((h) => h.progress[1] > 0 || h.done > 0)).toBe(true);
  });
});
