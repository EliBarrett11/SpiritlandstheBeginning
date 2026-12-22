import { describe, expect, it } from 'vitest';
import { CLASSIC, GOLDGRASS, PLANET_PRESETS } from '../src/sim/planetSettings';
import { SAVANNA_RULES } from '../src/sim/savanna';
import { BIRCH, BOTTLE, PARASOL, PINE, YELLOWBARK } from '../src/sim/trees';
import { WILDLIFE_BY_TERRAIN, WildlifeBrain, type WildEnv, type WildFrame } from '../src/render/wildlifeBrain';

const PLAINS = PLANET_PRESETS.find((p) => p.name === 'Golden Plains')!.settings;

describe('step 85: Goldgrass life (rules)', () => {
  it('grows savanna species only on savanna, about half the wood, Bottle trees holding 8 logs', async () => {
    const { World } = await import('../src/sim/world');
    const green = new World(1, CLASSIC), gold = new World(1, PLAINS);
    const logs = (w: InstanceType<typeof World>): number => {
      let n = 0;
      for (let t = 0; t < w.trees.count - w.trees.wild; t++) n += w.units.woods.logMax(t);
      return n;
    };
    const ratio = logs(gold) / logs(green);
    expect(ratio).toBeGreaterThan(0.38);
    expect(ratio).toBeLessThan(0.62);
    expect(gold.trees.perSpecies[PINE] + gold.trees.perSpecies[BIRCH]).toBe(0);
    for (const sp of [PARASOL, BOTTLE, YELLOWBARK]) expect(gold.trees.perSpecies[sp]).toBeGreaterThan(10);
    expect(green.trees.perSpecies.slice(PARASOL).reduce((a, b) => a + b, 0)).toBe(0);
    for (let t = 0; t < gold.trees.count - gold.trees.wild; t++)
      if (gold.trees.species[t] === BOTTLE && !gold.trees.giant[t]) expect(gold.units.woods.logMax(t)).toBe(SAVANNA_RULES.bottleLogs);
  });

  it('marks open grass on savanna ground only, clear of the village floors', async () => {
    const { World } = await import('../src/sim/world');
    const green = new World(1, CLASSIC), gold = new World(1, PLAINS);
    expect(green.units.openGrass.every((x) => x === 0)).toBe(true);
    const g = gold.units.graph;
    let n = 0;
    for (let p = 0; p < g.count; p++) {
      if (!gold.units.openGrass[p]) continue;
      n++;
      expect(gold.terrain.terrainAt(g.face[p], g.idx[p])).toBe(GOLDGRASS);
    }
    expect(n).toBeGreaterThan(g.count * 0.15);
    for (const u of gold.units.list) if (u.point >= 0) expect(gold.units.openGrass[u.point]).toBe(0);
  });
});

describe('step 85: Goldgrass wildlife (look only)', () => {
  const seeded = (seed: number): (() => number) => {
    let s = seed >>> 0;
    return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  };
  const env: WildEnv = { ground: () => 5, open: () => true, kind: () => GOLDGRASS };
  const frame: WildFrame = { focus: [0, 0, 1], radiusM: 80, altitude: 30, people: new Float32Array(0), peopleN: 0, night: false };

  it('savanna ground gets its own species', () => {
    const b = new WildlifeBrain(env, 200, seeded(3));
    for (let i = 0; i < 80; i++) b.update(0.05, frame);
    for (const sp of ['zebra', 'ostrich', 'starling'] as const) expect(b.count(sp)).toBeGreaterThan(0);
    for (const a of b.animals) expect(WILDLIFE_BY_TERRAIN[GOLDGRASS]).toContain(a.sp);
  });
});
