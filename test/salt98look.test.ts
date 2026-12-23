import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SALTSHORE } from '../src/sim/planetSettings';
import { DRUMLEAF, PINE, SALTPALM, SIGHWOOD, TREE_VARIANTS } from '../src/sim/trees';
import { buildAll, impostorLayout, speciesSet, type CardInfo } from '../src/render/treeShapes';
import { ALERT, FLY, GRAZE, HIDE, LEAP_S, WILDLIFE_BY_TERRAIN, WildlifeBrain, type WildEnv, type WildFrame } from '../src/render/wildlifeBrain';

describe('step 98: Saltshore tree shapes', () => {
  const load = (n: string, at: number): CardInfo[] => JSON.parse(readFileSync(`public/textures/${n}.json`, 'utf8')).cards.map((c: CardInfo) => ({ ...c, layer: c.layer + at }));
  const all = [...load('trees', 0), ...load('trees-desert', 8), ...load('trees-jungle', 16), ...load('trees-savanna', 40), ...load('trees-tundra', 52), ...load('trees-mire', 64), ...load('trees-ash', 72), ...load('trees-ember', 80), ...load('trees-stone', 92), ...load('trees-salt', 104)];
  const set = speciesSet(30);
  const lods = [buildAll(0, all, set), buildAll(1, all, set)];

  it('builds the three species after the others, and the impostor atlas still fits 8192 px', () => {
    for (const lod of lods) {
      expect(lod.length).toBe(31 * TREE_VARIANTS);
      lod.forEach((s, i) => expect(s.species * TREE_VARIANTS + s.variant).toBe(i));
    }
    const l = impostorLayout(set);
    expect(l.columns * l.bands).toBeGreaterThanOrEqual(31 * TREE_VARIANTS);
    expect(l.width).toBeLessThanOrEqual(8192);
    expect(l.height).toBeLessThanOrEqual(8192);
    // Stonecrown's atlas is laid out as before.
    expect(impostorLayout(speciesSet(27))).toMatchObject({ columns: 84, cell: 96 });
  });

  it('every tree is leafy with its own leaves, and costs about what a pine does', () => {
    for (const [l, lod] of lods.entries()) {
      const pineMax = Math.max(...lod.filter((p) => p.species === PINE).map((p) => p.bark.index.length + p.leaves.index.length));
      for (const s of lod) {
        if (s.species < SALTPALM) continue;
        expect(s.bark.index.length + s.leaves.index.length).toBeLessThanOrEqual(pineMax * (l ? 3 : 1.5));
        expect(s.cards).toBeGreaterThan(l ? 25 : 120);
        const first = 104 + (s.species - SALTPALM) * 4;
        for (let k = 1; k < s.leaves.extra.length; k += 2) {
          expect(s.leaves.extra[k]).toBeGreaterThanOrEqual(first);
          expect(s.leaves.extra[k]).toBeLessThan(first + 4);
        }
      }
    }
  });

  it('a Saltpalm leans out to sea (its +x), the Sighwood is tall and the Drumleaf low', () => {
    const top = (sp: number): number[] => lods[0].filter((s) => s.species === sp).map((s) => {
      let y = 0;
      for (let k = 1; k < s.leaves.positions.length; k += 3) y = Math.max(y, s.leaves.positions[k]);
      return y;
    });
    for (const s of lods[0].filter((q) => q.species === SALTPALM)) {
      let x = 0;
      for (let k = 0; k < s.leaves.positions.length; k += 3) x += s.leaves.positions[k];
      expect(x / (s.leaves.positions.length / 3)).toBeGreaterThan(1);
    }
    expect(Math.min(...top(SIGHWOOD))).toBeGreaterThan(Math.max(...top(DRUMLEAF)) * 1.8);
  });
});

describe('step 98: Saltshore wildlife (look only)', () => {
  const seeded = (seed: number): (() => number) => {
    let s = seed >>> 0;
    return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  };
  // A straight coast: the sea where x < 0, sand rising 4 cm a metre up from it.
  const env: WildEnv = { ground: (x) => Math.max(-6, x * 200 * (x < 0 ? 0.15 : 0.04)), open: (x) => x * 200 > 7, deep: (x) => x * 200 < -16, kind: () => SALTSHORE };
  const frame: WildFrame = { focus: [0.03, 0, 1], radiusM: 80, altitude: 25, people: new Float32Array(0), peopleN: 0, night: false };

  it('gets crabs, gulls, turtles and dolphins, each on its own ground', () => {
    const b = new WildlifeBrain(env, 200, seeded(5));
    for (let i = 0; i < 1200; i++) {
      b.update(0.05, frame);
      for (const a of b.animals) if (a.sp === 'dolphin') expect(a.p[0] * 200).toBeLessThan(-10);
    }
    for (const sp of WILDLIFE_BY_TERRAIN[SALTSHORE]) expect(b.count(sp), sp).toBeGreaterThan(0);
  });

  it('within 30 m of the strip its animals are about, and further inland they are not', () => {
    const at = (x: number): Set<string> => {
      const e: WildEnv = { ...env, kind: (px) => (px * 200 < 40 ? SALTSHORE : 0) };
      const b = new WildlifeBrain(e, 200, seeded(8));
      for (let i = 0; i < 100; i++) b.update(0.05, { ...frame, focus: [x / 200, 0, 1] });
      return new Set(b.animals.map((a) => a.sp));
    };
    expect([...at(55)]).toContain('gull');
    expect([...at(55)].some((s) => s === 'deer' || s === 'rabbit')).toBe(true);
    expect([...at(110)]).not.toContain('gull');
  });

  it('crabs race back to their holes and hide, and come out again', () => {
    const b = new WildlifeBrain(env, 200, seeded(3));
    b.place('crab', [0.06, 0, 1], 3);
    const quiet = { ...frame, radiusM: 0.001 + 60 };
    for (let i = 0; i < 60; i++) b.update(0.05, quiet);
    const crabs = b.animals.filter((a) => a.sp === 'crab' && a.group === 1);
    for (const a of crabs) b.scareAt(a.p, 1);
    for (let i = 0; i < 50; i++) b.update(0.05, quiet);
    for (const a of crabs) {
      expect(a.state).toBe(HIDE);
      expect(b.dist(a.p, a.home)).toBeLessThan(0.01);
    }
    for (let i = 0; i < 400; i++) b.update(0.05, quiet);
    expect(crabs.every((a) => a.state !== HIDE)).toBe(true);
  });

  it('turtles climb the sand, rest and go back to the water; dolphins leap', () => {
    const b = new WildlifeBrain(env, 200, seeded(9));
    b.place('turtle', [0.05, 0, 1], 1);
    b.place('dolphin', [-0.12, 0, 1], 3);
    const t = b.animals.find((a) => a.sp === 'turtle')!;
    let lo = 9, hi = -9, rests = 0, leaps = 0;
    for (let i = 0; i < 20 * 700; i++) {
      b.update(0.05, { ...frame, people: Float32Array.from(t.p), peopleN: 1 });
      const h = env.ground(t.p[0], t.p[1], t.p[2]);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
      if (t.state === GRAZE) rests++;
      expect(t.state).not.toBe(ALERT);
      for (const a of b.animals) if (a.sp === 'dolphin' && a.leap && a.leap < 0.05 / LEAP_S + 0.001) leaps++;
    }
    expect(hi).toBeGreaterThan(1.2);
    expect(hi).toBeLessThan(2);
    expect(lo).toBeLessThan(-0.2);
    expect(rests).toBeGreaterThan(100);
    expect(leaps).toBeGreaterThan(20);
  });

  it('gulls take off together when someone comes up', () => {
    const b = new WildlifeBrain(env, 200, seeded(4));
    b.place('gull', [0.06, 0, 1], 5);
    b.update(0.05, { ...frame, people: Float32Array.from([0.06, 0.01, 1]), peopleN: 1 });
    for (let i = 0; i < 10; i++) b.update(0.05, { ...frame, people: Float32Array.from([0.06, 0.01, 1]), peopleN: 1 });
    for (const a of b.animals) if (a.group === 1) expect(a.state).toBe(FLY);
  });
});
