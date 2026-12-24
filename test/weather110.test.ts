/**
 * Step 110 (weather step 4): Mirefen gets a drizzle, the Ashlands falling ash, Emberleaf light rain with leaves blowing
 * past, Stonecrown cloud on its peaks and no rain; every new mesh draws a finite number of copies (step 107b).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { DRIZZLE, LIGHT_RAIN, PEAK_M, shareOf, type Weights } from '../src/render/weatherKinds';
import { CLOUD_CAP_M, LeafView, PeakCloudView, SnowView, SparkView } from '../src/render/airFx';

const w = (o: Partial<Weights>): Weights => ({ desert: 0, jungle: 0, savanna: 0, tundra: 0, plain: 0, ...o });

describe('weather by terrain (step 110)', () => {
  it('drizzle on swamp, ash on volcanic land, light rain in autumn woods, no rain in the highlands', () => {
    expect(shareOf(w({ mire: 1 }), 5)).toMatchObject({ rain: DRIZZLE, snow: 0, ash: 0, mire: 1 });
    expect(shareOf(w({ ash: 1 }), 5)).toMatchObject({ rain: 0, snow: 0, sand: 0, ash: 1 });
    expect(shareOf(w({ ember: 1 }), 5)).toMatchObject({ rain: LIGHT_RAIN, snow: 0, ember: 1 });
    expect(shareOf(w({ stone: 1 }), 5)).toMatchObject({ rain: 0, snow: 0, stone: 1 });
  });

  it('peaks get snow there too, but not the Ashlands\' (ash falls on them)', () => {
    for (const k of ['mire', 'ember', 'stone'] as const) expect(shareOf(w({ [k]: 1 }), PEAK_M[1] + 1)).toMatchObject({ rain: 0, snow: 1 });
    expect(shareOf(w({ ash: 1 }), PEAK_M[1] + 1)).toMatchObject({ rain: 0, snow: 0, ash: 1 });
  });

  it('the cloud sits on high ground only', () => {
    expect(CLOUD_CAP_M[0]).toBeGreaterThan(12);
    const up = new THREE.Vector3(0, 1, 0), wind = new THREE.Vector3(1, 0, 0), heights = new THREE.CubeTexture();
    const banks = (h: number): number => {
      const v = new PeakCloudView({ ground: () => h, stone: () => 1 }, heights);
      for (let k = 0; k < 60; k++) v.update(up, 60, 1, wind, 1, 0.1);
      const a = v.mesh.geometry.getAttribute('spot').array;
      let n = 0;
      for (let k = 0; k < a.length; k += 4) if (a[k + 1] !== 0) n++;
      return n;
    };
    expect(banks(8)).toBe(0);
    expect(banks(35)).toBeGreaterThan(30);
  });

  it('ash, embers, leaves and peak cloud draw a finite number of copies', () => {
    const up = new THREE.Vector3(0, 1, 0), wind = new THREE.Vector3(1, 0, 0), heights = new THREE.CubeTexture();
    const ash = new SnowView(() => 1, heights, 'ash'), sparks = new SparkView(() => 1, heights), leaves = new LeafView(() => 1, heights);
    const cap = new PeakCloudView({ ground: () => 35, stone: () => 1 }, heights);
    ash.update(up, 22, 1, 0, wind, 1, 0.1);
    for (const v of [sparks, leaves, cap]) v.update(up, 22, 1, wind, 1, 0.1);
    for (const { mesh } of [ash, sparks, leaves, cap]) {
      expect(mesh.visible).toBe(true);
      expect(Number.isFinite((mesh.geometry as THREE.InstancedBufferGeometry).instanceCount)).toBe(true);
    }
  });
});
