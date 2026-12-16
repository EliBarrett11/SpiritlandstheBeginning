/**
 * Step 21: torch posts by the doors of finished buildings, braziers on the way to the Campfire, put out by enemies and
 * lit again by the tribe's own Kin. Deterministic, and nobody moves differently because of them.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { FACING_DIRS, hutCells } from '../src/sim/buildings';
import { ALIVE, KIN } from '../src/sim/units';
import { doorCorners, DOOR_POST, TORCH_RULES } from '../src/sim/torches';

function village(seed = 1): World {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: 4, kin: 10, wood: 5 });
  w.issue({ kind: 'setupVillage', village: 1, huts: 2, kin: 6, wood: 5 });
  for (let t = 0; t < 12; t++) w.step();
  return w;
}

describe('Step 21: torch posts', () => {
  it('puts the door corners on the door side of a footprint', () => {
    for (let f = 0; f < 8; f++) {
      const cells = hutCells(50, 50, f);
      const pts = doorCorners(cells, f);
      expect(pts.length).toBe(4);
      const [fi, fj] = FACING_DIRS[f];
      // Both in front of the middle point, and apart from each other.
      for (let k = 0; k < 4; k += 2) expect((pts[k] - 50) * fi + (pts[k + 1] - 50) * fj).toBeGreaterThan(0);
      expect(pts[0] !== pts[2] || pts[1] !== pts[3]).toBe(true);
    }
  });

  it('gives each finished building door posts, lit, in its tribe', () => {
    const w = village();
    const doors = w.torches.list.filter((t) => t.kind === DOOR_POST);
    expect(doors.length).toBeGreaterThanOrEqual(2 * 4);
    for (const t of doors) {
      const b = w.buildings.byId(t.building)!;
      expect(b).toBeDefined();
      expect(t.tribe).toBe(w.units.villageOfSite(b) % 4);
    }
    expect(w.torches.litCount()).toBeGreaterThan(0);
  });

  it('is put out by an enemy close by and lit again by its own Kin', () => {
    const w = village();
    const t = w.torches.list.find((p) => p.tribe === 0)!;
    expect(t).toBeDefined();
    const foe = w.units.list.find((u) => u.tribe === 1 && u.type === KIN && u.state === ALIVE)!;
    const friend = w.units.list.find((u) => u.tribe === 0 && u.type === KIN && u.state === ALIVE)!;
    const park = (u: typeof foe, at: readonly number[]): void => { u.p[0] = at[0]; u.p[1] = at[1]; u.p[2] = at[2]; };
    const away = foe.p.slice();
    // Step until the next check with the enemy standing on the post.
    for (let k = 0; k < TORCH_RULES.every; k++) { park(foe, t.p); w.step(); }
    expect(t.lit).toBe(0);
    expect(t.outTick).toBeGreaterThan(0);
    for (let k = 0; k < TORCH_RULES.every; k++) { park(foe, away); park(friend, t.p); w.step(); }
    expect(t.lit).toBe(1);
  });

  it('plays the same twice (checksums match)', () => {
    const a = village(7), b = village(7);
    for (let k = 0; k < 200; k++) { a.step(); b.step(); }
    expect(a.checksum()).toBe(b.checksum());
    expect(a.torches.list.length).toBe(b.torches.list.length);
  });
});
