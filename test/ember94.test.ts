import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CLASSIC, EMBERLEAF, PLANET_PRESETS } from '../src/sim/planetSettings';
import { BIRCH, COPPERBEECH, EMBERWOOD, GOLDENOAK, PINE, TREE_VARIANTS } from '../src/sim/trees';
import { buildAll, impostorLayout, speciesSet, type CardInfo } from '../src/render/treeShapes';
import { PASS, WILDLIFE_BY_TERRAIN, WildlifeBrain, type WildEnv, type WildFrame } from '../src/render/wildlifeBrain';

const AUTUMN = PLANET_PRESETS.find((p) => p.name === 'Autumn Woods')!.settings;

describe('step 94: Emberleaf (rules)', () => {
  it('a Classic planet has no Emberleaf trees', async () => {
    const { World } = await import('../src/sim/world');
    const w = new World(1, CLASSIC);
    expect(w.trees.perSpecies.slice(EMBERWOOD).reduce((a, b) => a + b, 0)).toBe(0);
  });

  it('Autumn Woods grows all three trees, standing in groves, with as much wood as the Classic woods', async () => {
    const { World } = await import('../src/sim/world');
    for (const seed of [1, 2]) {
      const green = new World(seed, CLASSIC), w = new World(seed, AUTUMN);
      expect(w.trees.perSpecies[PINE]).toBe(0);
      for (const sp of [EMBERWOOD, GOLDENOAK, COPPERBEECH]) expect(w.trees.perSpecies[sp]).toBeGreaterThan(w.trees.count * 0.08);
      const logs = (x: InstanceType<typeof World>): number => {
        let n = 0;
        for (let t = 0; t < x.trees.count - x.trees.wild; t++) n += x.units.woods.logMax(t);
        return n;
      };
      const share = logs(w) / logs(green);
      expect(share).toBeGreaterThan(0.85);
      expect(share).toBeLessThan(1.15);
      // Groves: a tree's near neighbours are its own kind far more often than chance (about a third).
      let same = 0, all = 0;
      const T = w.trees;
      for (let a = 0; a < T.count; a += 3)
        for (let b = 0; b < T.count; b++)
          if (a !== b && T.face[a] === T.face[b] && Math.abs(T.i[a] - T.i[b]) + Math.abs(T.j[a] - T.j[b]) <= 3) {
            all++;
            if (T.species[a] === T.species[b]) same++;
          }
      expect(same / all).toBeGreaterThan(0.5);
    }
  });
});

describe('step 94: Emberleaf tree shapes', () => {
  const load = (n: string, at: number): CardInfo[] => JSON.parse(readFileSync(`public/textures/${n}.json`, 'utf8')).cards.map((c: CardInfo) => ({ ...c, layer: c.layer + at }));
  const all = [...load('trees', 0), ...load('trees-desert', 8), ...load('trees-jungle', 16), ...load('trees-savanna', 40), ...load('trees-tundra', 52), ...load('trees-mire', 64), ...load('trees-ash', 72), ...load('trees-ember', 80)];
  const set = speciesSet(24);
  const lods = [buildAll(0, all, set), buildAll(1, all, set)];

  it('builds the three species after the others, and the impostor atlas still fits 8192 px', () => {
    for (const lod of lods) {
      expect(lod.length).toBe(25 * TREE_VARIANTS);
      lod.forEach((s, i) => expect(s.species * TREE_VARIANTS + s.variant).toBe(i));
    }
    const l = impostorLayout(set);
    expect(l.columns * l.bands).toBeGreaterThanOrEqual(25 * TREE_VARIANTS);
    expect(l.width).toBeLessThanOrEqual(8192);
    expect(l.height).toBeLessThanOrEqual(8192);
    // The Ashlands' and the swamp's atlases are laid out as before.
    expect(impostorLayout(speciesSet(21))).toMatchObject({ columns: 68, cell: 120 });
    expect(impostorLayout(speciesSet(18))).toMatchObject({ columns: 64, cell: 120 });
  });

  it('every tree is leafy with its own leaves, and costs about what a pine does', () => {
    for (const [l, lod] of lods.entries()) {
      const pineMax = Math.max(...lod.filter((p) => p.species === PINE).map((p) => p.bark.index.length + p.leaves.index.length));
      for (const s of lod) {
        if (s.species < EMBERWOOD) continue;
        expect(s.bark.index.length + s.leaves.index.length).toBeLessThanOrEqual(pineMax * (l ? 3 : 1.5));
        expect(s.cards).toBeGreaterThan(l ? 60 : 250);
        const first = 80 + (s.species - EMBERWOOD) * 4;
        for (let k = 1; k < s.leaves.extra.length; k += 2) {
          expect(s.leaves.extra[k]).toBeGreaterThanOrEqual(first);
          expect(s.leaves.extra[k]).toBeLessThan(first + 4);
        }
      }
    }
  });
});

describe('step 94: birches on mixed planets', () => {
  it('a birch wears only its own leaves, whatever other sets are loaded', () => {
    const own: CardInfo[] = JSON.parse(readFileSync('public/textures/trees.json', 'utf8')).cards;
    const more = own.map((c) => ({ ...c, layer: c.layer + 16 }));
    for (const s of buildAll(0, [...own, ...more], [BIRCH]))
      for (let k = 1; k < s.leaves.extra.length; k += 2) {
        expect(s.leaves.extra[k]).toBeGreaterThanOrEqual(4);
        expect(s.leaves.extra[k]).toBeLessThan(8);
      }
  });
});

describe('step 94: Emberleaf wildlife (look only)', () => {
  const seeded = (seed: number): (() => number) => {
    let s = seed >>> 0;
    return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  };
  const env: WildEnv = { ground: () => 0.5, open: () => true, kind: () => EMBERLEAF };
  const frame: WildFrame = { focus: [0, 0, 1], radiusM: 80, altitude: 25, people: new Float32Array(0), peopleN: 0, night: false };

  it('gets deer, squirrels and geese', () => {
    const b = new WildlifeBrain(env, 200, seeded(5));
    for (let i = 0; i < 120; i++) b.update(0.05, frame);
    for (const sp of ['deer', 'squirrel', 'goose'] as const) expect(b.count(sp)).toBeGreaterThan(0);
    for (const a of b.animals) expect(WILDLIFE_BY_TERRAIN[EMBERLEAF]).toContain(a.sp);
  });

  it('geese cross overhead in a V that holds together', () => {
    const b = new WildlifeBrain(env, 200, seeded(9));
    expect(b.skein([0.2, 0, 0.98], [0, 0, 1], 9, 22)).toBe(9);
    const width = (): number => {
      const v = b.animals.filter((a) => a.state === PASS);
      let m = 0;
      for (const p of v) for (const q of v) m = Math.max(m, Math.hypot(p.p[0] - q.p[0], p.p[1] - q.p[1], p.p[2] - q.p[2]) * 200);
      return m;
    };
    const w0 = width();
    expect(w0).toBeGreaterThan(10);
    const before = b.animals[0].p[0];
    for (let i = 0; i < 60; i++) b.update(0.05, { ...frame, radiusM: 80 });
    expect(b.animals[0].p[0]).toBeLessThan(before - 0.05);
    expect(Math.abs(width() - w0)).toBeLessThan(3);
  });
});
