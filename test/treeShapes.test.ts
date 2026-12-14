import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BIRCH, PINE, TREE_VARIANTS } from '../src/sim/trees';
import { buildAll, buildTree, IMPOSTOR_VIEWS, impostorLayout, TREE_HEIGHT, treeScale, type CardInfo } from '../src/render/treeShapes';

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
