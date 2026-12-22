import { describe, expect, it } from 'vitest';
import { CLASSIC, GREENWILD, PLANET_PRESETS } from '../src/sim/planetSettings';
import { SPHERE_UNITS } from '../src/sim/cube';
import { JUNGLE_RULES } from '../src/sim/jungle';
import { CANE, CROWN, FERN, MANGROVE, PADDLE, PINE, BIRCH, TREE_RULES } from '../src/sim/trees';
import { WILDLIFE_BY_TERRAIN, WildlifeBrain, type WildEnv, type WildFrame } from '../src/render/wildlifeBrain';

const WILD_GREEN = PLANET_PRESETS.find((p) => p.name === 'Wild Green')!.settings;

describe('step 83: Greenwild life (rules)', () => {
  it('grows jungle species only on jungle, about 1.5x the wood, Crowntrees holding 8 logs, mangroves into the swamps', async () => {
    const { World } = await import('../src/sim/world');
    const green = new World(1, CLASSIC), wild = new World(1, WILD_GREEN);
    const logs = (w: InstanceType<typeof World>): number => {
      let n = 0;
      for (let t = 0; t < w.trees.count - w.trees.wild; t++) n += w.units.woods.logMax(t);
      return n;
    };
    const ratio = logs(wild) / logs(green);
    expect(ratio).toBeGreaterThan(1.3);
    expect(ratio).toBeLessThan(1.9);
    expect(wild.trees.perSpecies[PINE] + wild.trees.perSpecies[BIRCH]).toBe(0);
    for (const sp of [CROWN, FERN, CANE, PADDLE, MANGROVE]) expect(wild.trees.perSpecies[sp]).toBeGreaterThan(50);
    expect(green.trees.perSpecies.slice(CROWN).reduce((a, b) => a + b, 0)).toBe(0);
    for (let t = 0; t < wild.trees.count - wild.trees.wild; t++) {
      if (wild.trees.species[t] === CROWN && !wild.trees.giant[t]) expect(wild.units.woods.logMax(t)).toBe(JUNGLE_RULES.crownLogs);
      // Below the usual tree line only mangroves, never below their depth.
      if (wild.trees.groundCm[t] < TREE_RULES.minHeightCm) expect(wild.trees.species[t]).toBe(MANGROVE);
      expect(wild.trees.groundCm[t]).toBeGreaterThanOrEqual(JUNGLE_RULES.mangroveMinCm);
    }
  });

  it('marks undergrowth on jungle ground only, clear of the village floors and the water', async () => {
    const { World } = await import('../src/sim/world');
    const green = new World(1, CLASSIC), wild = new World(1, WILD_GREEN);
    expect(green.units.undergrowth.every((x) => x === 0)).toBe(true);
    const g = wild.units.graph;
    let n = 0;
    for (let p = 0; p < g.count; p++) {
      if (!wild.units.undergrowth[p]) continue;
      n++;
      expect(wild.terrain.terrainAt(g.face[p], g.idx[p])).toBe(GREENWILD);
      expect(wild.terrain.heights[g.face[p]][g.idx[p]]).toBeGreaterThanOrEqual(JUNGLE_RULES.minCm);
    }
    expect(n).toBeGreaterThan(g.count * 0.15);
    // Every village's own Kin start out of the undergrowth (village floors are clear).
    for (const u of wild.units.list) if (u.point >= 0) expect(wild.units.undergrowth[u.point]).toBe(0);
  });

  it('hides someone in the undergrowth from an enemy further than hideM, not from one close by', async () => {
    const { World } = await import('../src/sim/world');
    const w = new World(1, WILD_GREEN);
    const U = w.units;
    // (Two stand-ins of different tribes: hostile() reads only these fields.)
    type Unit = Parameters<typeof U.hostile>[0];
    const mk = (tribe: number): Unit => ({ tribe, role: 0, veilT: 0, point: -1, p: [0, 0, 0], swing: -100000, disguisedAs: -1 }) as unknown as Unit;
    const a = mk(0), b = mk(1);
    const g = U.graph;
    const p = U.undergrowth.findIndex((x) => x === 1);
    const pos = [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]];
    b.point = p;
    (b as { p: number[] }).p = [...pos];
    (a as { p: number[] }).p = [...pos];
    expect(U.hostile(a, b)).toBe(true);
    const far = U.undergrowth.findIndex((x, q) => x === 1 && Math.hypot(g.pos[q * 3] - pos[0], g.pos[q * 3 + 1] - pos[1], g.pos[q * 3 + 2] - pos[2]) > (20 * SPHERE_UNITS) / 200);
    expect(far).toBeGreaterThan(0);
    (a as { p: number[] }).p = [g.pos[far * 3], g.pos[far * 3 + 1], g.pos[far * 3 + 2]];
    expect(U.hostile(a, b)).toBe(false);
  });
});

describe('step 83: Greenwild wildlife (look only)', () => {
  const R = 200;
  const seeded = (seed: number): (() => number) => {
    let s = seed >>> 0;
    return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  };
  const env: WildEnv = { ground: () => 5, open: () => true, kind: () => GREENWILD };
  const frame = (night: boolean): WildFrame => ({ focus: [0, 0, 1], radiusM: 80, altitude: 30, people: new Float32Array(0), peopleN: 0, night });

  it('jungle ground gets its own species: morphos by day, fireflies by night', () => {
    const day = new WildlifeBrain(env, R, seeded(1));
    for (let i = 0; i < 80; i++) day.update(0.05, frame(false));
    for (const sp of ['monkey', 'frog', 'parrot', 'morpho'] as const) expect(day.count(sp)).toBeGreaterThan(0);
    expect(day.count('firefly')).toBe(0);
    for (const a of day.animals) expect(WILDLIFE_BY_TERRAIN[GREENWILD]).toContain(a.sp);
    const night = new WildlifeBrain(env, R, seeded(2));
    for (let i = 0; i < 80; i++) night.update(0.05, frame(true));
    expect(night.count('firefly')).toBeGreaterThan(3);
    expect(night.count('morpho')).toBe(0);
  });
});
