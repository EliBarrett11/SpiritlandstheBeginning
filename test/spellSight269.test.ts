/**
 * Step 269: a tribe sees the spells it has cast until they are over, wherever they are; nobody else does, and what
 * changes the land for good is let go once the land has settled.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { SPHERE_UNITS } from '../src/sim/cube';
import { CALLER, ORDER_CAST, type Unit } from '../src/sim/units';
import * as SP from '../src/sim/spells';
import { VISION } from '../src/sim/vision';

type V = [number, number, number];
const { LAND, SPELLS, SPELL_COUNT, SPELL_SIGHT, spellSpan } = SP;

function world(): World {
  const w = new World(1);
  w.issue({ kind: 'setupVillage', village: 0, huts: 1, kin: 3, wood: 0 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  w.step();
  w.step();
  return w;
}
/** A dry, fairly open spot no tribe sees, well away from everybody, and one 12 m from it. */
function lonely(w: World): { at: V; from: V; point: number } {
  const g = w.units.graph;
  const h = (p: number): number => w.terrain.heights[g.face[p]][g.idx[p]];
  const pos = (p: number): V => [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]];
  const r = SP.unitsCm(6000);
  for (let p = 0; p < g.count; p += 37) {
    if (h(p) < 200 || h(p) > 1200) continue;
    if (w.units.list.some((u) => g.d2(p, u.p) < r * r) || w.terrain.villages.some((v) => g.d2(p, pos(g.idOf[v.face][v.j * (Math.round(Math.sqrt(w.terrain.heights[0].length))) + v.i])) < r * r)) continue;
    const near = SP.Spells.disc(g, p, pos(p), SP.unitsCm(1800));
    if (!near.every(([q]) => h(q) > 100)) continue;
    const from = near.find(([, d]) => d > SP.unitsCm(1100))![0];
    return { at: pos(p), from: pos(from), point: p };
  }
  throw new Error('no lonely spot');
}
/** The spell lands there, as if she had cast it from `from`. */
function land(w: World, spell: number, from: V, at: V): void {
  const her = w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
  if (SP.isLandSpell(spell)) w.units.spells.land(spell, 0, from, at);
  else (w.units as unknown as { magic(u: Partial<Unit>): void }).magic({ id: her.id, village: 0, spell, p: from, h: [SPHERE_UNITS, 0, 0], castAt: at, castU: 0 });
}
const run = (w: World, n: number): void => {
  for (let k = 0; k < n; k++) w.step();
};
/** Ticks (looked at every 4th) from now until tribe 0 no longer sees the point. */
function seenFor(w: World, point: number, most: number): number {
  let t = 0;
  while (t < most && w.vision.sees(0, point)) {
    run(w, VISION.every);
    t += VISION.every;
  }
  return t;
}

/** Spells that stay where they land, and how long each is at work (ticks). */
const STAY: readonly [number, number][] = [
  [SP.SPELL_BRIDGE, LAND.bridge.riseTicks], [SP.SPELL_LEVEL, LAND.level.ticks], [SP.SPELL_HUNGER, LAND.hunger.ticks], [SP.SPELL_QUAKE, LAND.quake.ticks],
  [SP.SPELL_MIRE, LAND.mire.lastTicks], [SP.SPELL_WALL, LAND.wall.lastTicks], [SP.SPELL_TIDE, LAND.tide.lastTicks], [SP.SPELL_WILD, 20],
  [SP.SPELL_STAR, LAND.star.delayTicks + LAND.star.ticks], [SP.SPELL_FEVER, LAND.fever.ticks], [SP.SPELL_WARD, LAND.ward.ticks], [SP.SPELL_VEIL, LAND.veil.ticks],
  [SP.SPELL_SWIFT, LAND.swift.ticks], [SP.SPELL_MEND, LAND.mend.ticks], [SP.SPELL_HAVEN, LAND.haven.ticks], [SP.SPELL_HUSH, LAND.hush.ticks], [SP.SPELL_SPEAR, 10],
  [SP.SPELL_EMBERS, LAND.embers.lastTicks], [SP.SPELL_SICK, LAND.sick.ticks], [SP.SPELL_HOWL, LAND.howl.ticks], [SP.SPELL_CALL, LAND.call.minTicks + LAND.call.kneelTicks],
  [SP.SPELL_TRANCE, LAND.trance.ticks], [SP.SPELL_BIND, 10], [SP.SPELL_GATE, LAND.gate.ticks], [SP.SPELL_FEATHER, LAND.feather.ticks],
];

describe('Step 269: a tribe sees its own spells', () => {
  for (const [spell, ticks] of STAY)
    it(`${SPELLS[spell].name}: seen by its caster while it lasts, by nobody else, and not for long after`, () => {
      const w = world(), { at, from, point } = lonely(w);
      expect(w.vision.sees(0, point)).toBe(false);
      land(w, spell, from, at);
      run(w, VISION.every);
      expect(w.vision.sees(0, point)).toBe(true);
      expect([1, 2, 3].some((t) => w.vision.sees(t, point))).toBe(false);
      const t = seenFor(w, point, ticks + 200);
      expect(t).toBeGreaterThanOrEqual(ticks - 2 * VISION.every);
      expect(t).toBeLessThanOrEqual(ticks + SPELL_SIGHT.tailTicks + 40);
      // Explored now: remembered as it was last seen.
      expect(w.vision.knows(0, point)).toBe(true);
      expect(w.units.spells.sights.length).toBe(0);
    });

  it('all of the spell is seen, not only its middle', () => {
    const w = world(), { at, from, point } = lonely(w);
    land(w, SP.SPELL_EMBERS, from, at);
    run(w, VISION.every);
    const g = w.units.graph;
    for (const [p] of SP.Spells.disc(g, point, at, SP.unitsCm(LAND.embers.radiusCm))) expect(w.vision.sees(0, p)).toBe(true);
  });

  it('a Rising Path is seen from end to end', () => {
    const w = world(), { at, from } = lonely(w), g = w.units.graph;
    land(w, SP.SPELL_BRIDGE, from, at);
    const pts = w.units.spells.morphs.flatMap((m) => m.pts);
    expect(pts.length).toBeGreaterThan(5);
    run(w, VISION.every);
    expect(pts.every((p) => w.vision.sees(0, p))).toBe(true);
    expect(g.count).toBeGreaterThan(0);
  });

  it('a Fire Mountain is seen while it erupts and its lava glows, and let go once all of it is cold', () => {
    const w = world(), { at, from, point } = lonely(w), S = w.units.spells;
    land(w, SP.SPELL_MOUNTAIN, from, at);
    let bombs = 0;
    for (let k = 0; k < LAND.mountain.ticks + LAND.lava.pourTicks; k++) {
      w.step();
      if (k < VISION.every) continue;
      expect(w.vision.sees(0, point)).toBe(true);
      for (const b of S.bombs) {
        bombs++;
        expect(w.vision.sees(0, w.units.graph.nearest(b.at, point))).toBe(true);
      }
    }
    expect(bombs).toBeGreaterThan(10);
    let hot = 0;
    while (S.lava.active.length && hot < 4000) {
      w.step();
      hot++;
      if (S.lava.active.length) expect(S.lava.active.every((p) => w.vision.sees(0, p))).toBe(true);
    }
    expect(hot).toBeGreaterThan(300);
    expect(hot).toBeLessThan(4000);
    expect(seenFor(w, point, 200)).toBeLessThanOrEqual(SPELL_SIGHT.tailTicks + 16);
    expect(S.sights.length).toBe(0);
  });

  it('a mire that has swallowed its fill is let go with the mud', () => {
    const w = world(), { at, from, point } = lonely(w), S = w.units.spells;
    land(w, SP.SPELL_MIRE, from, at);
    run(w, 8);
    const mud = S.mirePts[0];
    for (let k = 0; k < LAND.mire.swallow; k++) S.spendMire(mud);
    expect(seenFor(w, point, 300)).toBeLessThanOrEqual(SPELL_SIGHT.tailTicks + 16);
  });

  it('a whirlwind, a swarm, a bolt and the Night Drake are followed wherever they go', () => {
    const things: [number, (w: World) => readonly { readonly p: readonly number[] }[]][] = [
      [SP.SPELL_WIND, (w) => w.units.winds],
      [SP.SPELL_SWARM, (w) => w.units.swarms.map((s) => ({ p: s.at }))],
      [SP.SPELL_BOLT, (w) => w.units.bolts.map((b) => ({ p: b.to }))],
      [SP.SPELL_DRAKE, (w) => w.units.drakes],
    ];
    for (const [spell, list] of things) {
      const w = world(), { at, from, point } = lonely(w), g = w.units.graph;
      land(w, spell, from, at);
      let n = 0, last = point;
      for (let k = 0; k < 3000 && (k < 2 || list(w).length); k++) {
        w.step();
        for (const x of list(w)) {
          last = g.nearest(x.p, last);
          if (k >= VISION.every) {
            n++;
            expect(w.vision.sees(0, last), `${SPELLS[spell].name}, tick ${k}`).toBe(true);
          }
        }
      }
      if (spell !== SP.SPELL_BOLT) expect(n, SPELLS[spell].name).toBeGreaterThan(20);
      expect(list(w).length, SPELLS[spell].name).toBe(0);
      run(w, spellSpan(spell).ticks + SPELL_SIGHT.tailTicks + 8);
      expect(w.units.spells.sights.length).toBe(0);
    }
  }, 60_000);

  it('she sees the place from the moment she begins to cast', () => {
    const w = world(), { at, point } = lonely(w);
    const her = w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
    her.order = ORDER_CAST;
    her.spell = SP.SPELL_MOUNTAIN;
    her.castAt[0] = at[0]; her.castAt[1] = at[1]; her.castAt[2] = at[2];
    her.castTick = -1;
    const eyes = (): boolean => w.eyes().some((e) => e.point === point && e.tribe === 0);
    expect(eyes()).toBe(false); // (still walking there)
    her.castTick = w.tick;
    expect(eyes()).toBe(true);
  });

  it('a rival sees its own spells by the same rule', () => {
    const w = world(), { at, from, point } = lonely(w);
    w.units.spells.land(SP.SPELL_HAVEN, 1, from, at);
    run(w, VISION.every);
    expect(w.vision.sees(1, point)).toBe(true);
    expect(w.vision.sees(0, point)).toBe(false);
  });

  it('every spell in the book has a reach and a length', () => {
    for (let s = 0; s < SPELL_COUNT; s++) {
      const { cm, ticks } = spellSpan(s);
      expect(cm).toBeGreaterThan(0);
      expect(ticks).toBeGreaterThanOrEqual(0);
      expect(Number.isInteger(cm) && Number.isInteger(ticks)).toBe(true);
      if (SPELLS[s].ready) expect(cm).toBeLessThanOrEqual(5000);
    }
  });
});
