/**
 * Step 25: the Combat Arena's proposed rules (COMBAT2, the combat design page's defaults), on only by the
 * 'combatRules' command. Pairs, flanks, the shield's block, nerve and routs, the Shade's first strike; every fight
 * still replays to the same checksum, and with the rules off nothing changes.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { DEAD, DROWNED, ORDER_ATTACK, ROLE_EMBER, ROLE_SHADE, ROLE_SHIELD, type Unit } from '../src/sim/units';
import { SPHERE_UNITS } from '../src/sim/cube';
import { COMBAT2 } from '../src/sim/economy';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { findArenaSpot, type Ground } from '../src/ui/arena';

function at(w: World, v: number, eastM: number, northM: number): [number, number, number] {
  const c = w.units.villagePos(v);
  const n = c.map((x) => x / SPHERE_UNITS);
  let e = [-n[1], n[0], 0];
  const l = Math.hypot(...e);
  e = e.map((x) => x / l);
  const nn = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]];
  const p = c.map((x, k) => x + ((e[k] * eastM + nn[k] * northM) * SPHERE_UNITS) / PLANET_RADIUS_M);
  const L = Math.hypot(...p);
  return p.map((x) => Math.round((x * SPHERE_UNITS) / L)) as [number, number, number];
}
const live = (w: World, tribe: number, role?: number): Unit[] =>
  w.units.list.filter((u) => u.tribe === tribe && u.state !== DEAD && u.state !== DROWNED && (role === undefined || u.role === role));

function battle(seed: number, on: boolean, a: [number, number], b: [number, number], ticks: number, each?: (w: World) => void): { w: World; sums: number[] } {
  const w = new World(seed);
  if (on) w.issue({ kind: 'combatRules', on: true });
  w.issue({ kind: 'spawnArmy', village: 0, role: a[0], count: a[1], at: at(w, 0, 40, -12) });
  w.issue({ kind: 'spawnArmy', village: 1, role: b[0], count: b[1], at: at(w, 0, 40, 12) });
  w.step();
  w.issue({ kind: 'attackMove', ids: live(w, 0, a[0]).map((u) => u.id), target: at(w, 0, 40, 20) });
  w.issue({ kind: 'attackMove', ids: live(w, 1, b[0]).map((u) => u.id), target: at(w, 0, 40, -20) });
  const sums: number[] = [];
  for (let t = 0; t < ticks; t++) {
    w.step();
    each?.(w);
    if (t % 100 === 99) sums.push(w.checksum());
  }
  return { w, sums };
}

describe('Combat Arena rules (step 25)', () => {
  it('off by default; on, Shieldbearers fight to the death (up to four on one, side and back blows, blocks) and replay exactly', () => {
    expect(new World(3).units.combat2).toBe(false);
    let worstPair = 0;
    const r1 = battle(3, true, [ROLE_SHIELD, 10], [ROLE_SHIELD, 10], 900, (w) => {
      const n = new Map<number, number>();
      for (const u of w.units.list) if (u.order === ORDER_ATTACK && u.auto && u.foeU && u.state === 0 && u.acting) n.set(u.foeU, (n.get(u.foeU) ?? 0) + 1);
      for (const v of n.values()) worstPair = Math.max(worstPair, v);
    });
    const r2 = battle(3, true, [ROLE_SHIELD, 10], [ROLE_SHIELD, 10], 900);
    expect(r2.sums).toEqual(r1.sums);
    const s = r1.w.units.arenaStats;
    expect(s.routs).toBe(0);
    expect(s.flanks + s.backstabs).toBeGreaterThan(0);
    expect(s.blocks).toBeGreaterThan(0);
    // (Step 149: longer shoves; one thrown clear and its replacement can both be on their way back for a moment.)
    expect(worstPair).toBeLessThanOrEqual(COMBAT2.pairMax + 2);
    // To the death: one side is gone, nobody ran.
    const a = live(r1.w, 0).length, b = live(r1.w, 1).length;
    expect(a === 0 || b === 0).toBe(true);
    expect(r1.w.units.list.some((u) => u.routed)).toBe(false);
  }, 120000);

  it('Kin stand and fight a Shieldbearer instead of running', () => {
    const w = new World(4);
    w.issue({ kind: 'combatRules', on: true });
    w.issue({ kind: 'spawnArmy', village: 0, role: 0, count: 4, at: at(w, 0, 40, -3) });
    w.issue({ kind: 'spawnArmy', village: 1, role: ROLE_SHIELD, count: 1, at: at(w, 0, 40, 3) });
    w.step();
    const sb = live(w, 1, ROLE_SHIELD)[0];
    w.issue({ kind: 'attack', ids: [sb.id], unit: live(w, 0, 0)[0].id, building: 0 });
    let fought = 0;
    for (let t = 0; t < 150; t++) {
      w.step();
      fought = Math.max(fought, live(w, 0, 0).filter((u) => u.order === ORDER_ATTACK).length);
    }
    expect(fought).toBeGreaterThanOrEqual(2);
    expect(live(w, 0, 0).some((u) => u.act === 7)).toBe(false);
  }, 60000);

  it('the old rules are untouched when off', () => {
    const r = battle(3, false, [ROLE_SHIELD, 6], [ROLE_SHIELD, 6], 300);
    expect(r.w.units.arenaStats.routs + r.w.units.arenaStats.blocks + r.w.units.arenaStats.flanks).toBe(0);
    expect(r.w.units.list.every((u) => u.nerve === 100)).toBe(true);
  }, 60000);

  it('a disguised Shade strikes first from its disguise for triple damage, then is seen', () => {
    const w = new World(5);
    w.issue({ kind: 'combatRules', on: true });
    w.issue({ kind: 'spawnArmy', village: 1, role: ROLE_EMBER, count: 1, at: at(w, 0, 40, 6) });
    w.issue({ kind: 'spawnArmy', village: 0, role: ROLE_SHADE, count: 1, at: at(w, 0, 40, -2) });
    w.step();
    const shade = live(w, 0, ROLE_SHADE)[0], ember = live(w, 1, ROLE_EMBER)[0];
    w.issue({ kind: 'disguise', id: shade.id, tribe: 1 });
    w.issue({ kind: 'attackMove', ids: [shade.id], target: at(w, 0, 40, 10) });
    let first = -1;
    for (let t = 0; t < 200 && first < 0; t++) {
      const hp = ember.hp;
      w.step();
      if (ember.hp < hp) first = hp - ember.hp;
    }
    expect(first).toBeGreaterThanOrEqual(Math.trunc((COMBAT2.meleeDmg[ROLE_SHADE] * COMBAT2.shadeFirstPct) / 100));
    expect(shade.disguisedAs).toBe(-1);
    expect(w.units.arenaStats.firstStrikes).toBe(1);
  }, 60000);

  it('the arena finds flat ground, a slope (red uphill), a shore and a cliff edge away from the villages', () => {
    const w = new World(1);
    const g = w.units.graph;
    const ground = (d: number[]): number => {
      const p = d.map((x) => Math.round(x * SPHERE_UNITS));
      return w.units.groundCm(p, g.locate(p)) / 100;
    };
    const vs = w.terrain.villages.map((_, i) => w.units.villagePos(i).map((x) => x / SPHERE_UNITS) as [number, number, number]);
    for (const k of ['flat', 'slope', 'shore', 'cliff'] as Ground[]) {
      const s = findArenaSpot(k, vs[1], vs, ground, PLANET_RADIUS_M);
      expect(s, k).not.toBeNull();
      const at = (m: number): number => ground(s!.c.clone().addScaledVector(s!.axis, m / PLANET_RADIUS_M).normalize().toArray());
      if (k === 'slope') expect(at(-9) - at(9)).toBeGreaterThanOrEqual(4);
      if (k === 'shore') expect(Math.min(at(18), at(22))).toBeLessThan(-1);
      for (const v of vs) expect(Math.acos(Math.min(1, s!.c.dot({ x: v[0], y: v[1], z: v[2] } as never) / Math.hypot(...v))) * PLANET_RADIUS_M).toBeGreaterThan(50);
    }
  }, 60000);
});

describe('smooth fights (step 25c)', () => {
  it('fight clips have a contact frame in their first half, after the wind-up', async () => {
    const { readFileSync, existsSync } = await import('node:fs');
    const { contactFrame } = await import('../src/render/peopleClips');
    if (!existsSync('public/people/man_clips.json')) return;
    for (const who of ['man', 'woman']) {
      const f = JSON.parse(readFileSync(`public/people/${who}_clips.json`, 'utf8'));
      for (const c of ['push', 'shield-attack']) {
        const k = contactFrame(f, c);
        expect(k).toBeGreaterThan(5);
        expect(k).toBeLessThan(f.clips[c].frames * 0.6);
      }
    }
  });

  it('engaged fighters hold their place: most of a fight is spent standing and swinging, not circling', () => {
    let standing = 0, moving = 0;
    battle(3, true, [ROLE_SHIELD, 10], [ROLE_SHIELD, 10], 300, (w) => {
      const byId = new Map(w.units.list.map((x) => [x.id, x]));
      for (const u of w.units.list) {
        const f = byId.get(u.foeU);
        if (u.order !== ORDER_ATTACK || !f || u.state !== 0) continue;
        // Within 2.5 m of its enemy (engaged, not still on the way in).
        const d = Math.hypot(u.p[0] - f.p[0], u.p[1] - f.p[1], u.p[2] - f.p[2]) * (PLANET_RADIUS_M / SPHERE_UNITS);
        if (d > 2.5) continue;
        if (!u.walking) standing++;
        else moving++;
      }
    });
    expect(standing).toBeGreaterThan(moving);
  }, 60000);
});
