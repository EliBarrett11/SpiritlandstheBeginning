import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { decodeBC1, decodeBC5 } from '../src/render/bcDecode';
import { MAT_NAMES } from '../src/render/groundRules';

const DIR = 'public/textures';
const manifest = JSON.parse(readFileSync(`${DIR}/terrain.json`, 'utf8'));

/** Mean absolute difference between two columns (or rows) of an RGBA8 image, channels 0..chs-1. */
function lineDiff(img: Uint8Array, size: number, chs: number, a: number, b: number, rows: boolean): number {
  let sum = 0;
  for (let k = 0; k < size; k++) {
    const pa = rows ? (a * size + k) * 4 : (k * size + a) * 4;
    const pb = rows ? (b * size + k) * 4 : (k * size + b) * 4;
    for (let c = 0; c < chs; c++) sum += Math.abs(img[pa + c] - img[pb + c]);
  }
  return sum / (size * chs);
}

describe('ground texture tool output', () => {
  it('writes the manifest and three texture arrays of the right size', () => {
    expect(manifest.size).toBe(1024);
    // The ground materials, then the boulder stone (step 5b: a texture layer for the rock meshes, not a ground material),
    // then step 12a's three volcanic layers (lava, cooling crust, volcanic rock: placed by the spells, not the rules),
    // then step 67's river layers (river pebbles, wet bank rock: placed by the rivers).
    expect(manifest.layers).toBe(MAT_NAMES.length + 1 + 3 + 2);
    expect(manifest.materials.map((m: { name: string }) => m.name)).toEqual(['grass', 'earth', 'rock', 'sand', 'wetsand', 'forestfloor', 'cliff', 'scree', 'boulder', 'lava', 'crust', 'basalt', 'riverbed', 'wetrock']);
    for (const key of ['colour', 'normal', 'surface']) {
      const f = manifest.files[key];
      expect(existsSync(`${DIR}/${f.file}`)).toBe(true);
      const bytes = readFileSync(`${DIR}/${f.file}`).length;
      expect(bytes).toBe(f.bytes);
      expect(f.levels.length).toBe(11); // 1024 down to 1 x 1
      const blockBytes = f.format === 'bc1' ? 8 : 16;
      let total = 0;
      f.levels.forEach((l: { size: number; offset: number; bytesPerLayer: number }, i: number) => {
        expect(l.size).toBe(1024 >> i);
        expect(l.bytesPerLayer).toBe(Math.ceil(l.size / 4) ** 2 * blockBytes);
        expect(l.offset).toBe(total);
        total += l.bytesPerLayer * manifest.layers;
      });
      expect(total).toBe(bytes);
    }
  });

  it('every layer tiles seamlessly (edges match about as well as neighbouring columns inside)', () => {
    for (const key of ['colour', 'normal', 'surface']) {
      const f = manifest.files[key];
      const data = new Uint8Array(readFileSync(`${DIR}/${f.file}`));
      const l = f.levels[0];
      const size = l.size;
      for (let layer = 0; layer < manifest.layers; layer++) {
        const src = data.subarray(l.offset + layer * l.bytesPerLayer, l.offset + (layer + 1) * l.bytesPerLayer);
        const img = f.format === 'bc1' ? decodeBC1(src, size, size) : decodeBC5(src, size, size);
        const chs = f.format === 'bc1' ? 3 : 2;
        // Typical difference between neighbouring columns / rows inside the image.
        let inner = 0;
        for (const x of [100, 300, 511, 700, 900]) inner += lineDiff(img, size, chs, x, x + 1, false) + lineDiff(img, size, chs, x, x + 1, true);
        inner /= 10;
        const lr = lineDiff(img, size, chs, size - 1, 0, false);
        const tb = lineDiff(img, size, chs, size - 1, 0, true);
        const name = `${key} ${manifest.materials[layer].name}`;
        // Scree (step 5b) gets a little more room: its sharp-edged stones compress less evenly at BC block borders,
        // and its edge sits at ~1.65x the inner difference after three fixes (Elliott accepted the tolerance).
        const limit = inner * (manifest.materials[layer].name === 'scree' ? 1.9 : 1.6) + 2;
        expect(lr, `${name} left/right`).toBeLessThan(limit);
        expect(tb, `${name} top/bottom`).toBeLessThan(limit);
      }
    }
  });

  it('roughness follows the brief: wet sand is the shiniest, the rest matte', () => {
    const r = Object.fromEntries(manifest.materials.map((m: { name: string; avgRoughness: number }) => [m.name, m.avgRoughness]));
    expect(r.wetsand).toBeLessThan(0.45);
    for (const n of ['grass', 'earth', 'sand', 'forestfloor']) expect(r[n]).toBeGreaterThan(0.8);
    expect(r.rock).toBeGreaterThan(0.65);
    expect(r.rock).toBeLessThan(r.grass);
  });

  it('the last mip level holds each material\'s average colour', () => {
    const f = manifest.files.colour;
    const data = new Uint8Array(readFileSync(`${DIR}/${f.file}`));
    const l = f.levels[f.levels.length - 1];
    for (let layer = 0; layer < manifest.layers; layer++) {
      const img = decodeBC1(data.subarray(l.offset + layer * l.bytesPerLayer), 1, 1);
      const avg = manifest.materials[layer].avgLinear.map((c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055) * 255);
      for (let c = 0; c < 3; c++) expect(Math.abs(img[c] - avg[c])).toBeLessThan(10);
    }
  });
});
