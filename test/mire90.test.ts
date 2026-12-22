import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CLASSIC, MIREFEN, PLANET_PRESETS } from '../src/sim/planetSettings';
import { SPHERE_UNITS } from '../src/sim/cube';
import { FEN, MIRE_RULES } from '../src/sim/mire';
import { BIRCH, BOGCYPRESS, DROWNED, PINE, TREE_VARIANTS, WEEPWILLOW } from '../src/sim/trees';
import { buildAll, impostorLayout, speciesSet, TREE_HEIGHT, type CardInfo } from '../src/render/treeShapes';
import { WILDLIFE_BY_TERRAIN, WildlifeBrain, type WildEnv, type WildFrame } from '../src/render/wildlifeBrain';

const MIRE_LANDS = PLANET_PRESETS.find((p) => p.name === 'Mire Lands')!.settings;

describe('step 90: Mirefen land (rules)', () => {
  it('a planet without swamp has no fen, no fen cover and no swamp trees', async () => {
    const { World } = await import('../src/sim/world');
    const w = new World(1, CLASSIC);
    expect(w.terrain.mire).toBeNull();
    expect(w.units.mire.every((x) => x === 0)).toBe(true);
    expect(w.trees.perSpecies.slice(WEEPWILLOW).reduce((a, b) => a + b, 0)).toBe(0);
  });

  it('Mire Lands sinks its low ground into a wide, wadeable fen of pools and mud islands', async () => {
    const { World } = await import('../src/sim/world');
    for (const seed of [1, 2]) {
      const w = new World(seed, MIRE_LANDS);
      const m = w.terrain.mire!;
      expect(m.poolPoints).toBeGreaterThan(1000);
      expect(m.mudPoints).toBeGreaterThan(1000);
      // The fen's pools are shallow: Mirefen land that was sunk never goes below the fen's floor (only the sea does).
      let shallow = 0;
      for (let f = 0; f < 6; f++)
        for (let k = 0; k < w.terrain.heights[f].length; k++) {
          const h = w.terrain.heights[f][k];
          if (w.terrain.map.kind[f][k] === MIREFEN && h < 0 && h >= FEN.deepestCm) shallow++;
        }
      expect(shallow).toBeGreaterThan(1000);
    }
  });

  it('marks fen cover on Mirefen ground only, inside its heights and clear of the village floors', async () => {
    const { World } = await import('../src/sim/world');
    const w = new World(1, MIRE_LANDS);
    const g = w.units.graph;
    let n = 0;
    for (let p = 0; p < g.count; p++) {
      if (!w.units.mire[p]) continue;
      n++;
      expect(w.terrain.terrainAt(g.face[p], g.idx[p])).toBe(MIREFEN);
      const h = w.terrain.heights[g.face[p]][g.idx[p]];
      expect(h).toBeGreaterThanOrEqual(MIRE_RULES.coverMinCm);
      expect(h).toBeLessThanOrEqual(MIRE_RULES.coverMaxCm);
    }
    expect(n).toBeGreaterThan(g.count * 0.05);
    for (const u of w.units.list) if (u.point >= 0) expect(w.units.mire[u.point]).toBe(0);
  });

  it('hides someone in the reeds from an enemy further than hideM, not from one close by', async () => {
    const { World } = await import('../src/sim/world');
    const w = new World(1, MIRE_LANDS);
    const U = w.units;
    type Unit = Parameters<typeof U.hostile>[0];
    const mk = (tribe: number): Unit => ({ tribe, role: 0, veilT: 0, point: -1, p: [0, 0, 0], swing: -100000, disguisedAs: -1 }) as unknown as Unit;
    const a = mk(0), b = mk(1);
    const g = U.graph;
    const p = U.mire.findIndex((x) => x === 1);
    const pos = [g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]];
    b.point = p;
    (b as { p: number[] }).p = [...pos];
    (a as { p: number[] }).p = [...pos];
    expect(U.hostile(a, b)).toBe(true);
    const far = U.mire.findIndex((x, q) => x === 1 && Math.hypot(g.pos[q * 3] - pos[0], g.pos[q * 3 + 1] - pos[1], g.pos[q * 3 + 2] - pos[2]) > (20 * SPHERE_UNITS) / 200);
    expect(far).toBeGreaterThan(0);
    (a as { p: number[] }).p = [g.pos[far * 3], g.pos[far * 3 + 1], g.pos[far * 3 + 2]];
    expect(U.hostile(a, b)).toBe(false);
  });

  it('grows willows, drowned trees and bog cypress on the swamp; drowned trunks give fewer logs', async () => {
    const { World } = await import('../src/sim/world');
    const green = new World(1, CLASSIC), fen = new World(1, MIRE_LANDS);
    expect(fen.trees.perSpecies[PINE]).toBe(0);
    for (const sp of [WEEPWILLOW, DROWNED, BOGCYPRESS]) expect(fen.trees.perSpecies[sp]).toBeGreaterThan(100);
    // (Birches only on the drier hills above the fen.)
    expect(fen.trees.perSpecies[BIRCH]).toBeLessThan(fen.trees.perSpecies[WEEPWILLOW]);
    for (let t = 0; t < fen.trees.count - fen.trees.wild; t++) {
      if (fen.trees.species[t] === DROWNED) expect(fen.units.woods.logMax(t)).toBe(MIRE_RULES.drownedLogs);
      expect(fen.trees.groundCm[t]).toBeGreaterThanOrEqual(MIRE_RULES.treeMinCm);
    }
    const logs = (w: InstanceType<typeof World>): number => {
      let n = 0;
      for (let t = 0; t < w.trees.count - w.trees.wild; t++) n += w.units.woods.logMax(t);
      return n;
    };
    const ratio = logs(fen) / logs(green);
    expect(ratio).toBeGreaterThan(0.9);
    expect(ratio).toBeLessThan(1.6);
  });
});

describe('step 90: swamp tree shapes', () => {
  const load = (n: string, at: number): CardInfo[] => JSON.parse(readFileSync(`public/textures/${n}.json`, 'utf8')).cards.map((c: CardInfo) => ({ ...c, layer: c.layer + at }));
  const all = [...load('trees', 0), ...load('trees-desert', 8), ...load('trees-jungle', 16), ...load('trees-savanna', 40), ...load('trees-tundra', 52), ...load('trees-mire', 64)];
  const set = speciesSet(18);
  const lods = [buildAll(0, all, set), buildAll(1, all, set)];

  it('builds the three swamp species after the others, and the impostor atlas still fits 8192 px', () => {
    expect(load('trees-mire', 64).length).toBe(8);
    for (const lod of lods) {
      expect(lod.length).toBe(19 * TREE_VARIANTS);
      lod.forEach((s, i) => expect(s.species * TREE_VARIANTS + s.variant).toBe(i));
    }
    const l = impostorLayout(set);
    expect(l.bands).toBe(4);
    expect(l.width).toBeLessThanOrEqual(8192);
    expect(l.height).toBeLessThanOrEqual(8192);
    // Fewer species keep 128 px cells (their look is unchanged).
    expect(impostorLayout(speciesSet(15)).cell).toBe(128);
  });

  it('willow curtains hang near the ground; drowned trees are short and nearly bare; cost stays near a pine', () => {
    const pineMax = Math.max(...lods[0].filter((p) => p.species === PINE).map((p) => p.bark.index.length + p.leaves.index.length));
    for (const s of lods[0]) {
      if (s.species < WEEPWILLOW) continue;
      expect(s.bark.index.length + s.leaves.index.length).toBeLessThanOrEqual(pineMax * 1.5);
      if (s.species === WEEPWILLOW) {
        let low = Infinity;
        for (let k = 1; k < s.leaves.positions.length; k += 3) low = Math.min(low, s.leaves.positions[k]);
        expect(low).toBeLessThan(2);
        expect(s.cards).toBeGreaterThan(60);
      }
      if (s.species === DROWNED) expect(s.cards).toBeLessThanOrEqual(5);
    }
    expect(TREE_HEIGHT[DROWNED][1]).toBeLessThan(TREE_HEIGHT[BOGCYPRESS][0]);
  });
});

describe('step 90: Mirefen wildlife (look only)', () => {
  const seeded = (seed: number): (() => number) => {
    let s = seed >>> 0;
    return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  };
  const env: WildEnv = { ground: () => 0.5, open: () => true, kind: () => MIREFEN };
  const frame: WildFrame = { focus: [0, 0, 1], radiusM: 80, altitude: 25, people: new Float32Array(0), peopleN: 0, night: false };

  it('swamp ground gets herons, marsh frogs, dragonflies and midge swarms; midges stay in a tight cloud', () => {
    const b = new WildlifeBrain(env, 200, seeded(9));
    for (let i = 0; i < 120; i++) b.update(0.05, frame);
    for (const sp of ['heron', 'marshfrog', 'dragonfly', 'midge'] as const) expect(b.count(sp)).toBeGreaterThan(0);
    for (const a of b.animals) expect(WILDLIFE_BY_TERRAIN[MIREFEN]).toContain(a.sp);
    for (const a of b.animals) if (a.sp === 'midge') expect(Math.hypot(a.p[0] - a.home[0], a.p[1] - a.home[1], a.p[2] - a.home[2]) * 200).toBeLessThan(4);
  });
});
