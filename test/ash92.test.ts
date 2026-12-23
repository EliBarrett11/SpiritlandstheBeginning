import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ASHLANDS, CLASSIC, PLANET_PRESETS } from '../src/sim/planetSettings';
import { ASH_RULES, CINDER_CONES } from '../src/sim/ash';
import { pointIndex } from '../src/sim/cube';
import { ASHFIG, CHARRED, CINDERPINE, PINE, TREE_VARIANTS } from '../src/sim/trees';
import { buildAll, impostorLayout, speciesSet, type CardInfo } from '../src/render/treeShapes';
import { WILDLIFE_BY_TERRAIN, WildlifeBrain, type WildEnv, type WildFrame } from '../src/render/wildlifeBrain';

const FIRE_WORLD = PLANET_PRESETS.find((p) => p.name === 'Fire World')!.settings;

describe('step 92: Ashlands land (rules)', () => {
  it('a planet without Ashlands has no lava fields, no vents and no Ashlands trees', async () => {
    const { World } = await import('../src/sim/world');
    const w = new World(1, CLASSIC);
    expect(w.terrain.ash).toBeNull();
    expect(w.units.vent.every((x) => x === 0)).toBe(true);
    expect(w.trees.perSpecies.slice(CHARRED).reduce((a, b) => a + b, 0)).toBe(0);
  });

  it('Fire World raises lava-flow ridges and cinder cones, and breaks hot vents through the ash', async () => {
    const { World } = await import('../src/sim/world');
    for (const seed of [1, 2]) {
      const w = new World(seed, FIRE_WORLD);
      const a = w.terrain.ash!;
      expect(a.flowPoints).toBeGreaterThan(1000);
      // (Step 93: the Ember Caldera and the Steaming Springs now take some of the room; the caldera counts as a cone.)
      expect(a.cones.length).toBeGreaterThanOrEqual(2);
      // (Step 93: the Ember Caldera is listed with the cones; its own test is in ash93.)
      for (const c of a.cones.filter((o) => !(a.caldera && o.face === a.caldera.face && o.ci === a.caldera.ci && o.cj === a.caldera.cj))) {
        expect(c.rCells).toBeGreaterThanOrEqual(CINDER_CONES.radiusCells[0]);
        // The cone stands well above its foot, with a crater sunk into its top.
        const top = w.terrain.heights[c.face][pointIndex(c.ci, c.cj)];
        const rim = w.terrain.heights[c.face][pointIndex(c.ci + CINDER_CONES.craterCells, c.cj)];
        const H = w.terrain.heights[c.face], r = c.rCells;
        const foot = (H[pointIndex(c.ci + r, c.cj)] + H[pointIndex(c.ci - r, c.cj)] + H[pointIndex(c.ci, c.cj + r)] + H[pointIndex(c.ci, c.cj - r)]) / 4;
        expect(rim - foot).toBeGreaterThan(300);
        expect(rim).toBeGreaterThan(top);
      }
      expect(a.vents.length).toBeGreaterThan(10);
      for (const v of a.vents) {
        expect(w.terrain.terrainAt(v.face, pointIndex(v.i, v.j))).toBe(ASHLANDS);
        expect(w.terrain.heights[v.face][pointIndex(v.i, v.j)]).toBeGreaterThan(0);
      }
      expect(w.units.vent.some((x) => x === 1)).toBe(true);
    }
  });

  it('a hot vent hurts whoever stands on it, a little at a time', async () => {
    const { World } = await import('../src/sim/world');
    const w = new World(1, FIRE_WORLD);
    w.issue({ kind: 'setupVillage', village: 0, huts: 1, kin: 2, wood: 5 });
    w.step();
    const U = w.units, g = U.graph;
    const me = U.list.find((u) => u.village === 0 && u.state === 0)!;
    expect(me).toBeTruthy();
    const p = U.vent.findIndex((x) => x === 1);
    // Stand on the vent and hold still there (tools-style: as the rules would find someone who walked onto it).
    const stand = (): void => {
      me.point = p;
      me.p[0] = g.pos[p * 3]; me.p[1] = g.pos[p * 3 + 1]; me.p[2] = g.pos[p * 3 + 2];
    };
    while ((U as unknown as { tickNo: number }).tickNo % ASH_RULES.ventEveryTicks !== 0) w.step();
    const hp0 = me.hp;
    stand();
    w.step();
    expect(me.hp).toBe(hp0 - ASH_RULES.ventHurt);
    // Off the vent, no more harm.
    const off = U.vent.findIndex((x, q) => x === 0 && U.graph.face[q] === U.graph.face[p]);
    for (let i = 0; i < ASH_RULES.ventEveryTicks; i++) {
      me.point = off;
      me.p[0] = g.pos[off * 3]; me.p[1] = g.pos[off * 3 + 1]; me.p[2] = g.pos[off * 3 + 2];
      w.step();
    }
    expect(me.hp).toBe(hp0 - ASH_RULES.ventHurt);
  });

  it('grows few trees, mostly charred snags that give little wood, and none on a vent', async () => {
    const { World } = await import('../src/sim/world');
    const green = new World(1, CLASSIC), ash = new World(1, FIRE_WORLD);
    expect(ash.trees.perSpecies[PINE]).toBe(0);
    for (const sp of [CHARRED, CINDERPINE, ASHFIG]) expect(ash.trees.perSpecies[sp]).toBeGreaterThan(30);
    expect(ash.trees.perSpecies[CHARRED]).toBeGreaterThan(ash.trees.perSpecies[CINDERPINE]);
    const vents = new Set(ash.terrain.ash!.vents.map((v) => `${v.face}:${v.i}:${v.j}`));
    for (let t = 0; t < ash.trees.count - ash.trees.wild; t++) {
      if (ash.trees.species[t] === CHARRED) expect(ash.units.woods.logMax(t)).toBe(ASH_RULES.charredLogs);
      expect(vents.has(`${ash.trees.face[t]}:${ash.trees.i[t]}:${ash.trees.j[t]}`)).toBe(false);
    }
    const logs = (w: InstanceType<typeof World>): number => {
      let n = 0;
      for (let t = 0; t < w.trees.count - w.trees.wild; t++) n += w.units.woods.logMax(t);
      return n;
    };
    // Very little wood: well under a third of the woods'.
    expect(logs(ash) / logs(green)).toBeLessThan(0.3);
  });
});

describe('step 92: Ashlands tree shapes', () => {
  const load = (n: string, at: number): CardInfo[] => JSON.parse(readFileSync(`public/textures/${n}.json`, 'utf8')).cards.map((c: CardInfo) => ({ ...c, layer: c.layer + at }));
  const all = [...load('trees', 0), ...load('trees-desert', 8), ...load('trees-jungle', 16), ...load('trees-savanna', 40), ...load('trees-tundra', 52), ...load('trees-mire', 64), ...load('trees-ash', 72)];
  const set = speciesSet(21);
  const lods = [buildAll(0, all, set), buildAll(1, all, set)];

  it('builds the three Ashlands species after the others, and the impostor atlas still fits 8192 px', () => {
    expect(load('trees-ash', 72).length).toBe(8);
    for (const lod of lods) {
      expect(lod.length).toBe(22 * TREE_VARIANTS);
      lod.forEach((s, i) => expect(s.species * TREE_VARIANTS + s.variant).toBe(i));
    }
    const l = impostorLayout(set);
    expect(l.columns * l.bands).toBeGreaterThanOrEqual(22 * TREE_VARIANTS);
    expect(l.width).toBeLessThanOrEqual(8192);
    expect(l.height).toBeLessThanOrEqual(8192);
    // A swamp planet's atlas is laid out as before.
    expect(impostorLayout(speciesSet(18)).columns).toBe(64);
  });

  it('charred snags are bare; Cinderpines and Ashfigs carry leaves; cost stays near a pine', () => {
    const pineMax = Math.max(...lods[0].filter((p) => p.species === PINE).map((p) => p.bark.index.length + p.leaves.index.length));
    for (const s of lods[0]) {
      if (s.species < CHARRED) continue;
      expect(s.bark.index.length + s.leaves.index.length).toBeLessThanOrEqual(pineMax * 1.5);
      if (s.species === CHARRED) expect(s.cards).toBeLessThanOrEqual(1);
      else expect(s.cards).toBeGreaterThan(20);
    }
  });
});

describe('step 92: Ashlands wildlife (look only)', () => {
  const seeded = (seed: number): (() => number) => {
    let s = seed >>> 0;
    return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  };
  const env: WildEnv = { ground: () => 0.5, open: () => true, kind: () => ASHLANDS };
  const frame: WildFrame = { focus: [0, 0, 1], radiusM: 80, altitude: 25, people: new Float32Array(0), peopleN: 0, night: false };

  it('Ashlands ground gets ravens, ash moths and black lizards', () => {
    const b = new WildlifeBrain(env, 200, seeded(5));
    for (let i = 0; i < 120; i++) b.update(0.05, frame);
    for (const sp of ['raven', 'ashmoth', 'blacklizard'] as const) expect(b.count(sp)).toBeGreaterThan(0);
    for (const a of b.animals) expect(WILDLIFE_BY_TERRAIN[ASHLANDS]).toContain(a.sp);
  });
});
