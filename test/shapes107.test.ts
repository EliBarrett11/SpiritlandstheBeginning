/** Step 107: shapes built ahead on another thread are the ones the match would build itself. */
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { shapesReady, startShapes, takeShape } from '../src/render/shapesAhead';
import { ANIMAL_SHAPES, packShape, unpackShape } from '../src/render/wildlife';

const flat = (s: object): THREE.BufferGeometry[] => (s instanceof THREE.BufferGeometry ? [s] : Object.values(s));

describe('step 107: shapes built ahead', () => {
  it('come through the thread change unchanged', () => {
    for (const name of ['deer', 'crow', 'marshFrog', 'midge'] as const) {
      const made = flat(ANIMAL_SHAPES[name]());
      const sent = flat(unpackShape(structuredClone(packShape(ANIMAL_SHAPES[name]()))));
      expect(sent.length).toBe(made.length);
      made.forEach((g, i) => {
        expect(Object.keys(sent[i].attributes)).toEqual(Object.keys(g.attributes));
        for (const k of Object.keys(g.attributes)) {
          expect(sent[i].attributes[k].itemSize).toBe(g.attributes[k].itemSize);
          expect(sent[i].attributes[k].normalized).toBe(g.attributes[k].normalized);
          expect(Buffer.from(new Uint8Array(sent[i].attributes[k].array.buffer)).equals(Buffer.from(new Uint8Array(g.attributes[k].array.buffer)))).toBe(true);
        }
        expect(sent[i].index?.array).toEqual(g.index?.array);
      });
    }
  });

  it('are built on the spot where there are no workers', async () => {
    startShapes(); // (no Worker here)
    await shapesReady('animals');
    expect(takeShape('deer')).toBeUndefined();
  });
});
