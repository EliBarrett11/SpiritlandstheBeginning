import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BIRCH, PALM, PINE, SNAG, THORN, TREE_VARIANTS, CANE, CROWN, FERN, MANGROVE, PADDLE, PARASOL, BOTTLE, YELLOWBARK, FROSTFIR, CROOKWILLOW, PALETREE } from '../src/sim/trees';
import { buildAll, buildElder, buildTree, IMPOSTOR_VIEWS, impostorLayout, speciesSet, TREE_HEIGHT, treeScale, type CardInfo } from '../src/render/treeShapes';

const cards: CardInfo[] = JSON.parse(readFileSync('public/textures/trees.json', 'utf8')).cards;
const shapes = [buildAll(0, cards), buildAll(1, cards)];

describe('tree shapes', () => {
  it('has 12 variants per species at both levels of detail', () => {
    for (const lod of shapes) {
      expect(lod.length).toBe(2 * TREE_VARIANTS);
      expect(lod.filter((s) => s.species === PINE).length).toBe(TREE_VARIANTS);
      expect(lod.filter((s) => s.species === BIRCH).length).toBe(TREE_VARIANTS);
    }
  });

  it('bark faces outward (step 95: it faced in, and every trunk showed the inside of its far wall)', () => {
    const elder = buildElder(cards.map((c) => ({ ...c, layer: 80 })), () => 0);
    for (const s of [shapes[0][0], shapes[0][TREE_VARIANTS], elder]) {
      const p = s.bark.positions, n = s.bark.normals, ix = s.bark.index;
      let out = 0, all = 0;
      for (let t = 0; t < ix.length; t += 3) {
        const [a, b, c] = [ix[t] * 3, ix[t + 1] * 3, ix[t + 2] * 3];
        const e = [0, 1, 2].map((k) => p[b + k] - p[a + k]), f = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
        const d = (e[1] * f[2] - e[2] * f[1]) * n[a] + (e[2] * f[0] - e[0] * f[2]) * n[a + 1] + (e[0] * f[1] - e[1] * f[0]) * n[a + 2];
        if (Math.abs(d) < 1e-9) continue;
        all++;
        if (d > 0) out++;
      }
      expect(out / all).toBeGreaterThan(0.97);
    }
  });

  it('is the same every time (seeded)', () => {
    const a = buildTree(PINE, 5, 0, cards);
    const b = buildTree(PINE, 5, 0, cards);
    expect(Array.from(a.bark.positions)).toEqual(Array.from(b.bark.positions));
    expect(Array.from(a.leaves.positions)).toEqual(Array.from(b.leaves.positions));
  });

  it('keeps every tree in its species height range: pine 12-20 m, birch 8-15 m', () => {
    const range = { [PINE]: [12, 20], [BIRCH]: [8, 15] };
    for (const lod of shapes)
      for (const s of lod) {
        // The scale comes from the near shape (what the rules' size maps to); mid shapes share its skeleton.
        const near = shapes[0][s.species * TREE_VARIANTS + s.variant];
        for (const size of [0, 128, 255]) {
          const h = s.height * treeScale(s.species, size, near.height);
          expect(h).toBeGreaterThanOrEqual(range[s.species as 0 | 1][0]);
          expect(h).toBeLessThanOrEqual(range[s.species as 0 | 1][1]);
        }
      }
    expect(TREE_HEIGHT[PINE][0]).toBeGreaterThanOrEqual(12);
  });

  it('mid shapes keep the near shape (same height within 0.6 m) with far fewer cards', () => {
    for (let i = 0; i < shapes[0].length; i++) {
      const n = shapes[0][i], m = shapes[1][i];
      expect(Math.abs(n.height - m.height)).toBeLessThan(0.6);
      expect(m.cards).toBeLessThan(n.cards / 2.5);
    }
  });

  it('has its trunk base in the ground (root flare below the origin) and crowns in proportion to a 1.75 m person', () => {
    for (const s of shapes[0]) {
      let minY = Infinity;
      for (let k = 1; k < s.bark.positions.length; k += 3) minY = Math.min(minY, s.bark.positions[k]);
      expect(minY).toBeLessThan(-0.5);
      expect(s.crownY).toBeGreaterThan(s.species === PINE ? s.height * 0.6 : s.height * 0.5);
    }
  });

  it('has one impostor atlas entry per variant', () => {
    const l = impostorLayout();
    expect(l.entries.length).toBe(2 * TREE_VARIANTS);
    expect(new Set(l.entries.map((e) => `${e.species}-${e.variant}`)).size).toBe(2 * TREE_VARIANTS);
    expect(new Set(l.entries.map((e) => e.column)).size).toBe(2 * TREE_VARIANTS);
    expect(l.rows).toBe(IMPOSTOR_VIEWS);
    expect(l.width).toBeLessThanOrEqual(8192);
  });
});

describe('step 81: desert tree shapes', () => {
  // Desert cards come after the pine and birch ones (layers 8-15), as the game appends them.
  const desertCards: CardInfo[] = JSON.parse(readFileSync('public/textures/trees-desert.json', 'utf8')).cards.map((c: CardInfo) => ({ ...c, layer: c.layer + 8 }));
  const all = [...cards, ...desertCards];
  const desert = [buildAll(0, all, speciesSet(4)), buildAll(1, all, speciesSet(4))];

  it('builds palm, ironthorn and snag variants after the pines and birches', () => {
    for (const lod of desert) {
      expect(lod.length).toBe(5 * TREE_VARIANTS);
      for (const sp of [PALM, THORN, SNAG]) expect(lod.filter((s) => s.species === sp).length).toBe(TREE_VARIANTS);
      lod.forEach((s, i) => expect(s.species * TREE_VARIANTS + s.variant).toBe(i));
    }
    expect(impostorLayout(speciesSet(4)).entries.length).toBe(5 * TREE_VARIANTS);
  });

  it('palms carry fronds, ironthorns a wide flat crown, snags no leaves', () => {
    for (const s of desert[0]) {
      if (s.species === PALM) expect(s.cards).toBeGreaterThan(20);
      if (s.species === THORN) {
        expect(s.cards).toBeGreaterThan(40);
        expect(s.crownR).toBeGreaterThan(3);
      }
      if (s.species === SNAG) expect(s.cards).toBe(1);
      // A fair cost: no desert tree near shape is bigger than the pines' biggest.
      const pineMax = Math.max(...desert[0].filter((p) => p.species === PINE).map((p) => p.bark.index.length + p.leaves.index.length));
      expect(s.bark.index.length + s.leaves.index.length).toBeLessThanOrEqual(pineMax * 1.2);
    }
  });
});

describe('step 83: jungle tree shapes', () => {
  // Jungle cards come after the woods' and the desert's (layers 16-39); barks after theirs too.
  const desertCards: CardInfo[] = JSON.parse(readFileSync('public/textures/trees-desert.json', 'utf8')).cards.map((c: CardInfo) => ({ ...c, layer: c.layer + 8 }));
  const jungleCards: CardInfo[] = JSON.parse(readFileSync('public/textures/trees-jungle.json', 'utf8')).cards.map((c: CardInfo) => ({ ...c, layer: c.layer + 16 }));
  const all = [...cards, ...desertCards, ...jungleCards];
  const set = speciesSet(9);
  const lods = [buildAll(0, all, set), buildAll(1, all, set)];

  it('builds the five jungle species after the woods and the desert, in species order', () => {
    expect(jungleCards.length).toBe(24);
    for (const lod of lods) {
      expect(lod.length).toBe(10 * TREE_VARIANTS);
      lod.forEach((s, i) => expect(s.species * TREE_VARIANTS + s.variant).toBe(i));
    }
    const l = impostorLayout(set);
    expect(l.entries.length).toBe(10 * TREE_VARIANTS);
    expect(l.width).toBeLessThanOrEqual(8192);
    expect(l.bands).toBe(2);
  });

  it('every jungle tree has leaves, uses only its own cards, and costs no more than a pine (the Crowntree two)', () => {
    const pineMax = Math.max(...lods[0].filter((p) => p.species === PINE).map((p) => p.bark.index.length + p.leaves.index.length));
    const own: Record<number, [number, number]> = { [CROWN]: [16, 40], [FERN]: [20, 24], [CANE]: [24, 28], [PADDLE]: [28, 32], [MANGROVE]: [32, 36] };
    for (const s of lods[0]) {
      if (s.species < CROWN) continue;
      expect(s.cards).toBeGreaterThan(4);
      const [lo, hi] = own[s.species];
      for (let k = 1; k < s.leaves.extra.length; k += 2) {
        expect(s.leaves.extra[k]).toBeGreaterThanOrEqual(lo);
        expect(s.leaves.extra[k]).toBeLessThan(hi);
      }
      expect(s.bark.index.length + s.leaves.index.length).toBeLessThanOrEqual(pineMax * (s.species === CROWN ? 2 : 1.2));
    }
    // The Crowntree is the tallest thing in the jungle.
    expect(TREE_HEIGHT[CROWN][0]).toBeGreaterThan(TREE_HEIGHT[CANE][1]);
  });
});

describe('step 85: savanna tree shapes', () => {
  // Savanna cards come after the woods', the desert's and the jungle's (layers 40-51).
  const desertCards: CardInfo[] = JSON.parse(readFileSync('public/textures/trees-desert.json', 'utf8')).cards.map((c: CardInfo) => ({ ...c, layer: c.layer + 8 }));
  const jungleCards: CardInfo[] = JSON.parse(readFileSync('public/textures/trees-jungle.json', 'utf8')).cards.map((c: CardInfo) => ({ ...c, layer: c.layer + 16 }));
  const savannaCards: CardInfo[] = JSON.parse(readFileSync('public/textures/trees-savanna.json', 'utf8')).cards.map((c: CardInfo) => ({ ...c, layer: c.layer + 40 }));
  const all = [...cards, ...desertCards, ...jungleCards, ...savannaCards];
  const set = speciesSet(12);
  const lods = [buildAll(0, all, set), buildAll(1, all, set)];

  it('builds the three savanna species after the others, in species order', () => {
    expect(savannaCards.length).toBe(12);
    for (const lod of lods) {
      expect(lod.length).toBe(13 * TREE_VARIANTS);
      lod.forEach((s, i) => expect(s.species * TREE_VARIANTS + s.variant).toBe(i));
    }
    const l = impostorLayout(set);
    expect(l.width).toBeLessThanOrEqual(8192);
    expect(l.height).toBeLessThanOrEqual(8192);
    expect(l.bands).toBe(3);
  });

  it('every savanna tree has leaves, uses only its own cards, and costs no more than a pine', () => {
    const pineMax = Math.max(...lods[0].filter((p) => p.species === PINE).map((p) => p.bark.index.length + p.leaves.index.length));
    const own: Record<number, [number, number]> = { [PARASOL]: [40, 44], [BOTTLE]: [44, 48], [YELLOWBARK]: [48, 52] };
    for (const s of lods[0]) {
      if (s.species < PARASOL) continue;
      expect(s.cards).toBeGreaterThan(4);
      const [lo, hi] = own[s.species];
      for (let k = 1; k < s.leaves.extra.length; k += 2) {
        expect(s.leaves.extra[k]).toBeGreaterThanOrEqual(lo);
        expect(s.leaves.extra[k]).toBeLessThan(hi);
      }
      expect(s.bark.index.length + s.leaves.index.length).toBeLessThanOrEqual(pineMax * 1.2);
    }
    // The Parasol tree is wider than it is tall; the Bottle tree's trunk is the fattest of all.
    const par = lods[0].filter((s) => s.species === PARASOL);
    for (const p of par) expect(p.crownR * 2).toBeGreaterThan(p.height);
    expect(TREE_HEIGHT[BOTTLE][1]).toBeGreaterThan(TREE_HEIGHT[PARASOL][1]);
  });
});

describe('step 86: tundra tree shapes', () => {
  const load = (n: string, at: number): CardInfo[] => JSON.parse(readFileSync(`public/textures/${n}.json`, 'utf8')).cards.map((c: CardInfo) => ({ ...c, layer: c.layer + at }));
  const tundraCards = load('trees-tundra', 52);
  const all = [...cards, ...load('trees-desert', 8), ...load('trees-jungle', 16), ...load('trees-savanna', 40), ...tundraCards];
  const set = speciesSet(15);
  const lods = [buildAll(0, all, set), buildAll(1, all, set)];

  it('builds the three tundra species after the others, in species order', () => {
    expect(tundraCards.length).toBe(12);
    for (const lod of lods) {
      expect(lod.length).toBe(16 * TREE_VARIANTS);
      lod.forEach((s, i) => expect(s.species * TREE_VARIANTS + s.variant).toBe(i));
    }
    const l = impostorLayout(set);
    expect(l.width).toBeLessThanOrEqual(8192);
    expect(l.height).toBeLessThanOrEqual(8192);
  });

  it('every tundra tree has leaves, uses only its own cards, and costs no more than a pine', () => {
    const pineMax = Math.max(...lods[0].filter((p) => p.species === PINE).map((p) => p.bark.index.length + p.leaves.index.length));
    const own: Record<number, [number, number]> = { [FROSTFIR]: [52, 56], [CROOKWILLOW]: [56, 60], [PALETREE]: [60, 64] };
    for (const s of lods[0]) {
      if (s.species < FROSTFIR) continue;
      expect(s.cards).toBeGreaterThan(4);
      const [lo, hi] = own[s.species];
      for (let k = 1; k < s.leaves.extra.length; k += 2) {
        expect(s.leaves.extra[k]).toBeGreaterThanOrEqual(lo);
        expect(s.leaves.extra[k]).toBeLessThan(hi);
      }
      expect(s.bark.index.length + s.leaves.index.length).toBeLessThanOrEqual(pineMax * 1.2);
    }
    // The Frostfir is a narrow spire: much taller than it is wide.
    for (const f of lods[0].filter((s) => s.species === FROSTFIR)) {
      let w = 0;
      for (let k = 0; k < f.leaves.positions.length; k += 3) w = Math.max(w, Math.hypot(f.leaves.positions[k], f.leaves.positions[k + 2]));
      expect(f.height).toBeGreaterThan(w * 3.5);
    }
    expect(TREE_HEIGHT[CROOKWILLOW][1]).toBeLessThan(TREE_HEIGHT[PALETREE][0]);
  });
});
