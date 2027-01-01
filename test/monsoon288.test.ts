/** The monsoon (Greenwild's rare event): its curtains of rain and the water off the leaves, only where there is one. */
import { describe, expect, it } from 'vitest';
import { InstancedBufferAttribute, Vector3, type InstancedBufferGeometry } from 'three/webgpu';
import { CROWN, PADDLE, PALM, PINE, type TreeList } from '../src/sim/trees';
import { PourView, POURS, STREAMS } from '../src/render/pourOff';
import { curtainU, setCurtain } from '../src/render/rainCurtain';
import { cubeToDir, R } from '../src/render/terrainMath';
import { fallAt, pourAt, type FrontNow } from '../src/render/weatherLook';

const front = (o: Partial<FrontNow> = {}): FrontNow => ({ dir: [0, 1, 0], radiusM: 75, strength: 1, way: [1, 0, 0], wet: 1, rain: 1, gaps: 0, cloud: 1, snow: 0, storm: 0, rare: 1, sand: 0, north: 0, soot: 0, white: 0, pour: 1, dry: 0, ghost: 0, gale: 0, hail: 0, squall: 0, ...o });

describe('the monsoon', () => {
  it('is over the land its rain falls on, and nowhere else', () => {
    expect(pourAt([front()], [0, 1, 0])).toBe(1);
    expect(pourAt([front({ pour: 0 })], [0, 1, 0])).toBe(0);
    for (let a = 0; a < 0.5; a += 0.02) expect(pourAt([front()], [Math.sin(a), Math.cos(a), 0])).toBeCloseTo(fallAt([front()], [Math.sin(a), Math.cos(a), 0]));
  });

  it('hangs its curtains only on the side of the planet looked at, and not at 0 steps', () => {
    const cam = new Vector3(0, 260, 0), focus = new Vector3(0, 203, 0);
    setCurtain([front()], 0, cam, focus, 60, 26);
    expect(curtainU.what.value.toArray()).toEqual([1, 75]);
    for (const [f, steps] of [[[], 26], [[front({ pour: 0 })], 26], [[front({ dir: [0, -1, 0] })], 26], [[front()], 0]] as const) {
      setCurtain(f, 0, cam, focus, 60, steps);
      expect(curtainU.what.value.x).toBe(0);
    }
  });

  it('pours off standing jungle trees near the place looked at, from under the crown to the ground', () => {
    const species = [CROWN, PADDLE, PALM, PINE, CROWN], n = species.length;
    const zero = (): Uint8Array => new Uint8Array(n);
    const list = { count: n, face: zero(), i: Uint16Array.from([100, 101, 102, 100, 103]), j: new Uint16Array(n).fill(100), u: zero(), v: zero(), species: Uint8Array.from(species), variant: zero(), size: new Uint8Array(n).fill(128),
      pos: new Int32Array(n * 3), groundCm: new Int32Array(n).fill(300), perSpecies: [], wild: 0, giant: zero(), old: -1 } as unknown as TreeList;
    const v = [0, 0, 0];
    cubeToDir(0, 100, 100, v);
    const view = new PourView(list, () => 3, (t) => t !== 4);
    view.update(new Vector3(...v).normalize(), 40, 1, 1, 0.1);
    expect(view.mesh.visible).toBe(true);
    expect(view.count).toBe(POURS[CROWN].n + POURS[PADDLE].n + POURS[PALM].n);
    expect(view.count).toBeLessThan(STREAMS);
    const a = ((view.mesh.geometry as InstancedBufferGeometry).getAttribute('spot') as InstancedBufferAttribute).array;
    for (let k = 0; k < view.count; k++) {
      const h = Math.hypot(a[k * 4], a[k * 4 + 1], a[k * 4 + 2]) - R;
      expect(a[k * 4 + 3]).toBeGreaterThan(1);
      expect(h - a[k * 4 + 3]).toBeCloseTo(3, 1);
    }
    view.update(new Vector3(...v).normalize(), 40, 0, 1, 0.1);
    expect(view.mesh.visible).toBe(false);
  });
});
