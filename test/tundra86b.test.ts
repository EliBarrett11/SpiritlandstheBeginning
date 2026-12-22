import { describe, expect, it } from 'vitest';
import { CLASSIC, FROSTMOOR, PLANET_PRESETS } from '../src/sim/planetSettings';
import { WILDLIFE_BY_TERRAIN, WildlifeBrain, type WildEnv, type WildFrame } from '../src/render/wildlifeBrain';
import { BIRCH, CROOKWILLOW, FROSTFIR, PALETREE, PINE } from '../src/sim/trees';

const ICE_AGE = PLANET_PRESETS.find((p) => p.name === 'Ice Age')!.settings;

describe('step 86: Frostmoor life (rules)', () => {
  it('grows tundra species only on tundra, about half the wood', async () => {
    const { World } = await import('../src/sim/world');
    const green = new World(1, CLASSIC), cold = new World(1, ICE_AGE);
    const logs = (w: InstanceType<typeof World>): number => {
      let n = 0;
      for (let t = 0; t < w.trees.count - w.trees.wild; t++) n += w.units.woods.logMax(t);
      return n;
    };
    const ratio = logs(cold) / logs(green);
    expect(ratio).toBeGreaterThan(0.38);
    expect(ratio).toBeLessThan(0.62);
    expect(cold.trees.perSpecies[PINE] + cold.trees.perSpecies[BIRCH]).toBe(0);
    for (const sp of [FROSTFIR, CROOKWILLOW, PALETREE]) expect(cold.trees.perSpecies[sp]).toBeGreaterThan(10);
    expect(green.trees.perSpecies.slice(FROSTFIR).reduce((a, b) => a + b, 0)).toBe(0);
  });
});

describe('step 86: Frostmoor wildlife (look only)', () => {
  const seeded = (seed: number): (() => number) => {
    let s = seed >>> 0;
    return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  };
  const env: WildEnv = { ground: () => 5, open: () => true, kind: () => FROSTMOOR };
  const frame: WildFrame = { focus: [0, 0, 1], radiusM: 80, altitude: 30, people: new Float32Array(0), peopleN: 0, night: false };

  it('tundra ground gets its own species', () => {
    const b = new WildlifeBrain(env, 200, seeded(5));
    for (let i = 0; i < 80; i++) b.update(0.05, frame);
    for (const sp of ['caribou', 'snowhare', 'raven', 'ptarmigan'] as const) expect(b.count(sp)).toBeGreaterThan(0);
    for (const a of b.animals) expect(WILDLIFE_BY_TERRAIN[FROSTMOOR]).toContain(a.sp);
  });
});
