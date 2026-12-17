/**
 * The Spell Workshop (?spellshop=1): its stage commands (despawn, restore) in the rules, and the Spirit Bolt
 * look table (every look value of the bolt in one place, the template for later spells).
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { ALIVE, CALLER, KIN, ROLE_SHIELD } from '../src/sim/units';
import { HUT, HEALTH_FULL, DESTROYED } from '../src/sim/buildings';
import { BOLT_DRAFT, BOLT_LOOK, SPELL_LOOKS } from '../src/render/spellLooks';
import { SPELL_BOLT } from '../src/sim/spells';

function world(seed = 3): World {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 12, wood: 5 });
  w.issue({ kind: 'spawnCaller', village: 0 });
  for (let k = 0; k < 3; k++) w.step();
  return w;
}
const play = (w: World): void => {
  const c = w.units.list.find((u) => u.type === CALLER)!;
  w.issue({ kind: 'spawnAt', village: 0, target: [c.p[0], c.p[1], c.p[2]], count: 3, role: ROLE_SHIELD });
  w.step();
  const ids = w.units.list.filter((u) => u.role === ROLE_SHIELD).map((u) => u.id);
  w.issue({ kind: 'despawn', ids: ids.slice(0, 2) });
  for (let k = 0; k < 5; k++) w.step();
};

describe('Spell Workshop', () => {
  it('despawn acts on the stage people only, and replays the same', () => {
    const w = world();
    play(w);
    const shields = w.units.list.filter((u) => u.role === ROLE_SHIELD);
    const alive = shields.filter((u) => u.state === ALIVE);
    expect(alive.length).toBe(1);
    expect(w.units.list.filter((u) => u.type === CALLER && u.state === ALIVE).length).toBe(1);
    expect(w.units.list.filter((u) => u.type === KIN && u.role === 0 && u.state === ALIVE).length).toBe(12);
    const w2 = world();
    play(w2);
    expect(w2.checksum()).toBe(w.checksum());
  });

  it('restore mends a hurt, burning Hut', () => {
    const w = world();
    const b = w.buildings.list.find((x) => x.type === HUT && x.state !== DESTROYED)!;
    w.issue({ kind: 'hurt', id: b.id, amount: 400 });
    w.issue({ kind: 'burn', id: b.id });
    w.step();
    expect(b.health).toBeLessThan(HEALTH_FULL);
    w.issue({ kind: 'restore', id: b.id });
    w.step();
    expect(b.health).toBe(HEALTH_FULL);
    expect(b.fire).toBe(0);
  });

  it('Spirit Bolt: one look table, colours and numbers only', () => {
    expect(SPELL_LOOKS[SPELL_BOLT]).toBe(BOLT_LOOK);
    // The live look is the old one (no core, halo or sparks) until the proposed look is approved.
    expect([BOLT_LOOK.coreSize, BOLT_LOOK.haloSize, BOLT_LOOK.sparkRate]).toEqual([0, 0, 0]);
    expect(Object.keys(BOLT_DRAFT).sort()).toEqual(Object.keys(BOLT_LOOK).sort());
    for (const [k, v] of Object.entries(BOLT_LOOK)) {
      if (k.endsWith('Colour')) expect(String(v)).toMatch(/^#[0-9a-f]{6}$/);
      else expect(Number.isFinite(v) && (v as number) >= 0).toBe(true);
    }
  });
});
