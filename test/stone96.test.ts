import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { CLASSIC, PLANET_PRESETS, STONECROWN } from '../src/sim/planetSettings';
import { FACE_POINTS, GRID_N, PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { SPHERE_UNITS } from '../src/sim/cube';
import { STONE_RULES } from '../src/sim/highlands';
import { generateTerrain } from '../src/sim/terrain';
import { CRAGBERRY, KNOTWOOD, PINE, TREE_VARIANTS, WINDPINE } from '../src/sim/trees';
import { PATHING } from '../src/sim/economy';
import { World } from '../src/sim/world';
import { buildAll, impostorLayout, speciesSet, type CardInfo } from '../src/render/treeShapes';
import { FLEE, FLY, WILDLIFE_BY_TERRAIN, WildlifeBrain, type WildEnv, type WildFrame } from '../src/render/wildlifeBrain';

const HEIGHTS = PLANET_PRESETS.find((p) => p.name === 'Stone Heights')!.settings;
const S = GRID_N + 1;

describe('step 96: Stonecrown (rules)', () => {
  let green: World, w: World;
  beforeAll(() => {
    green = new World(1, CLASSIC);
    w = new World(1, HEIGHTS);
  });

  it('a Classic planet has none of it', () => {
    expect(green.terrain.highland).toBeNull();
    expect(green.trees.perSpecies.slice(WINDPINE).reduce((a, b) => a + b, 0)).toBe(0);
    expect(green.units.stone.some((x) => x !== 0)).toBe(false);
  });

  it('is the same planet every time', () => {
    const a = generateTerrain(1, HEIGHTS), b = generateTerrain(1, HEIGHTS);
    expect(a.checksum()).toBe(b.checksum());
    expect(a.highland).toEqual(b.highland);
    expect(new World(1, HEIGHTS).checksum()).toBe(w.checksum());
  });

  it('stands far higher than the woods, in terraces with walls nobody can climb, yet every part can be reached', () => {
    const highShare = (x: World): number => {
      let hi = 0, land = 0;
      for (const h of x.terrain.heights) for (let k = 0; k < FACE_POINTS; k++) if (h[k] > 0) { land++; if (h[k] > 1500) hi++; }
      return hi / land;
    };
    expect(highShare(w)).toBeGreaterThan(highShare(green) * 1.5);
    expect(w.terrain.highland!.terracePoints).toBeGreaterThan(2000);
    // Walking from the first village (no deep water, no slope the pathfinder refuses) reaches nearly all dry land.
    const g = w.units.graph;
    const cm = (p: number): number => w.terrain.heights[g.face[p]][g.idx[p]];
    const seen = new Uint8Array(g.count);
    const v = w.terrain.villages[0];
    const q = [g.idOf[v.face][v.j * S + v.i]];
    seen[q[0]] = 1;
    let walls = 0;
    for (let n = 0; n < q.length; n++)
      for (let k = g.nStart[q[n]]; k < g.nStart[q[n] + 1]; k++) {
        const nb = g.nList[k];
        if (seen[nb] || cm(nb) < -PATHING.deepCm) continue;
        const a = q[n] * 3, b = nb * 3;
        const run = (Math.hypot(g.pos[a] - g.pos[b], g.pos[a + 1] - g.pos[b + 1], g.pos[a + 2] - g.pos[b + 2]) / SPHERE_UNITS) * PLANET_RADIUS_M * 100;
        if ((Math.abs(cm(nb) - cm(q[n])) * 1000) / run > PATHING.maxGradePerMille) { walls++; continue; }
        seen[nb] = 1;
        q.push(nb);
      }
    let land = 0, got = 0;
    for (let p = 0; p < g.count; p++) if (cm(p) > 0) { land++; got += seen[p]; }
    expect(walls).toBeGreaterThan(2000);
    expect(got / land).toBeGreaterThan(0.85);
  });

  it('holds tarns above the sea: small deep lakes on the terraces', () => {
    const T = w.terrain.highland!.tarns;
    expect(T.length).toBeGreaterThan(1);
    for (const t of T) {
      const k = t.cj * S + t.ci;
      expect(w.terrain.map.kind[t.face][k]).toBe(STONECROWN);
      expect(t.levelCm).toBeGreaterThan(200);
      expect(w.terrain.heights[t.face][k]).toBeLessThan(t.levelCm - 200);
      expect(w.terrain.lakes.list.some((l) => l.face === t.face && l.ci === t.ci && l.cj === t.cj)).toBe(true);
    }
  });

  it('has loose stone on its slopes and lookout ground up high, and neither in the villages', () => {
    const st = w.units.stone, g = w.units.graph;
    const n = [0, 0, 0];
    for (const x of st) n[x]++;
    expect(n[1]).toBeGreaterThan(st.length * 0.08);
    expect(n[1]).toBeLessThan(st.length * 0.45);
    expect(n[2]).toBeGreaterThan(500);
    for (let p = 0; p < st.length; p++) if (st[p] === 2) expect(w.terrain.heights[g.face[p]][g.idx[p]]).toBeGreaterThanOrEqual(STONE_RULES.lookoutCm);
    for (const v of w.terrain.villages) {
      const p = st.findIndex((_x, q) => g.face[q] === v.face && g.idx[q] === v.j * S + v.i);
      if (p >= 0) expect(st[p]).toBe(0);
    }
  });

  it('grows its own three trees, with about half the wood of the woods', () => {
    expect(w.trees.perSpecies[PINE]).toBe(0);
    for (const sp of [WINDPINE, CRAGBERRY, KNOTWOOD]) expect(w.trees.perSpecies[sp]).toBeGreaterThan(80);
    const logs = (x: World): number => {
      let n = 0;
      for (let t = 0; t < x.trees.count - x.trees.wild; t++) n += x.units.woods.logMax(t);
      return n;
    };
    const share = logs(w) / logs(green);
    expect(share).toBeGreaterThan(0.38);
    expect(share).toBeLessThan(0.65);
  });
});

describe('step 96: Stonecrown tree shapes', () => {
  const load = (n: string, at: number): CardInfo[] => JSON.parse(readFileSync(`public/textures/${n}.json`, 'utf8')).cards.map((c: CardInfo) => ({ ...c, layer: c.layer + at }));
  const all = [...load('trees', 0), ...load('trees-desert', 8), ...load('trees-jungle', 16), ...load('trees-savanna', 40), ...load('trees-tundra', 52), ...load('trees-mire', 64), ...load('trees-ash', 72), ...load('trees-ember', 80), ...load('trees-stone', 92)];
  const set = speciesSet(27);
  const lods = [buildAll(0, all, set), buildAll(1, all, set)];

  it('builds the three species after the others, and the impostor atlas still fits 8192 px', () => {
    for (const lod of lods) {
      expect(lod.length).toBe(28 * TREE_VARIANTS);
      lod.forEach((s, i) => expect(s.species * TREE_VARIANTS + s.variant).toBe(i));
    }
    const l = impostorLayout(set);
    expect(l.columns * l.bands).toBeGreaterThanOrEqual(28 * TREE_VARIANTS);
    expect(l.width).toBeLessThanOrEqual(8192);
    expect(l.height).toBeLessThanOrEqual(8192);
    // Emberleaf's atlas is laid out as before.
    expect(impostorLayout(speciesSet(24))).toMatchObject({ columns: 75, cell: 108 });
  });

  it('every tree is leafy with its own leaves, and costs about what a pine does', () => {
    for (const [l, lod] of lods.entries()) {
      const pineMax = Math.max(...lod.filter((p) => p.species === PINE).map((p) => p.bark.index.length + p.leaves.index.length));
      for (const s of lod) {
        if (s.species < WINDPINE) continue;
        expect(s.bark.index.length + s.leaves.index.length).toBeLessThanOrEqual(pineMax * (l ? 3 : 1.5));
        expect(s.cards).toBeGreaterThan(l ? 25 : 120);
        const first = 92 + (s.species - WINDPINE) * 4;
        for (let k = 1; k < s.leaves.extra.length; k += 2) {
          expect(s.leaves.extra[k]).toBeGreaterThanOrEqual(first);
          expect(s.leaves.extra[k]).toBeLessThan(first + 4);
        }
      }
    }
  });

  it("a Windpine's crown streams downwind (its +x)", () => {
    for (const s of lods[0]) {
      if (s.species !== WINDPINE) continue;
      let x = 0;
      for (let k = 0; k < s.leaves.positions.length; k += 3) x += s.leaves.positions[k];
      expect(x / (s.leaves.positions.length / 3)).toBeGreaterThan(1);
    }
  });
});

describe('step 96: Stonecrown wildlife (look only)', () => {
  const seeded = (seed: number): (() => number) => {
    let s = seed >>> 0;
    return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  };
  const env: WildEnv = { ground: () => 0.5, open: () => true, kind: () => STONECROWN };
  const frame: WildFrame = { focus: [0, 0, 1], radiusM: 80, altitude: 25, people: new Float32Array(0), peopleN: 0, night: false };

  it('gets goats, eagles and marmots', () => {
    const b = new WildlifeBrain(env, 200, seeded(5));
    for (let i = 0; i < 160; i++) b.update(0.05, frame);
    for (const sp of ['goat', 'eagle', 'marmot'] as const) expect(b.count(sp)).toBeGreaterThan(0);
    for (const a of b.animals) expect(WILDLIFE_BY_TERRAIN[STONECROWN]).toContain(a.sp);
  });

  it('goats and marmots run from people; eagles never come down', () => {
    const b = new WildlifeBrain(env, 200, seeded(7));
    b.place('goat', [0, 0, 1], 3);
    b.place('marmot', [0.02, 0, 1], 2);
    b.place('eagle', [0, 0.02, 1], 1);
    const near = { ...frame, people: Float32Array.from([0.02, 0.01, 1]), peopleN: 1 };
    for (let i = 0; i < 10; i++) b.update(0.05, near);
    for (const a of b.animals) {
      if (a.sp === 'eagle') {
        expect(a.state).toBe(FLY);
        expect(a.alt).toBeGreaterThan(15);
      } else if (a.group <= 3) expect(a.state).toBe(FLEE);
    }
  });
});
