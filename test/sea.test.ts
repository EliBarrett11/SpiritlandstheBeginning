import { describe, expect, it } from 'vitest';
import { PLANET_RADIUS } from '../src/render/planet';

import { MIN_CLEARANCE } from '../src/render/cameraRig';
import {
  FOAM_DEPTH_M, MAX_WAVE_HEIGHT, OPAQUE_DEPTH, SEABED_CULL_M, WAVE_GROUPS, foamAmount, seenThroughWater, waterTransmittance,
  waveGroupWeights, waveHeight,
} from '../src/render/seaLook';
import { UNDERWATER_CULL_M } from '../src/render/terrainLod';

const lum = (c: readonly number[]): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const SAND: [number, number, number] = [0.4, 0.35, 0.26];

describe('water colour', () => {
  it('gets darker and less see-through with depth', () => {
    let prevLum = Infinity;
    let prevT = Infinity;
    for (let d = 0; d <= 12; d += 0.5) {
      const c = seenThroughWater(SAND, d);
      const t = lum(waterTransmittance(2 * d));
      expect(lum(c)).toBeLessThanOrEqual(prevLum + 1e-9);
      expect(t).toBeLessThanOrEqual(prevT + 1e-9);
      prevLum = lum(c);
      prevT = t;
    }
  });

  it('shows the seabed clearly at the edge and hardly at all by the opaque depth', () => {
    expect(lum(waterTransmittance(2 * 0.1))).toBeGreaterThan(0.9);
    expect(lum(waterTransmittance(2 * OPAQUE_DEPTH[0]))).toBeLessThan(0.45);
  });

  it('turns sand turquoise in 1-4 m (blue-green above red), slate blue when deep', () => {
    for (const d of [1, 2, 4]) {
      const c = seenThroughWater(SAND, d);
      expect(c[1]).toBeGreaterThan(c[0]);
      expect(c[2]).toBeGreaterThan(c[0]);
    }
    const deep = seenThroughWater(SAND, 12);
    expect(deep[2]).toBeGreaterThan(deep[1]);
    expect(deep[1]).toBeGreaterThan(deep[0]);
  });

  it('stops drawing the seabed only where the water is already opaque', () => {
    expect(UNDERWATER_CULL_M).toBe(SEABED_CULL_M);
    expect(-SEABED_CULL_M).toBeGreaterThan(OPAQUE_DEPTH[1]);
  });
});

describe('foam', () => {
  const phases = Array.from({ length: 24 }, (_, i) => (i / 24) * Math.PI * 2);
  const peak = (d: number): number => Math.max(...phases.map((p) => foamAmount(d, p)));
  const avg = (d: number): number => phases.reduce((a, p) => a + foamAmount(d, p), 0) / phases.length;

  it('is zero in deep water and on dry land', () => {
    for (const d of [FOAM_DEPTH_M, 2, 5, 20]) expect(peak(d)).toBe(0);
    expect(peak(0)).toBe(0);
    expect(peak(-1)).toBe(0);
  });

  it('is strongest in the shallowest band', () => {
    const bands = [0.05, 0.3, 0.6, 0.9, 1.2, 1.5];
    const shallowest = avg(bands[0]);
    for (const d of bands.slice(1)) expect(avg(d)).toBeLessThan(shallowest);
  });

  it('moves: the wash lines change with the phase', () => {
    const vals = phases.map((p) => foamAmount(0.5, p));
    expect(Math.max(...vals) - Math.min(...vals)).toBeGreaterThan(0.3);
  });
});

describe('waves', () => {
  it('stay within half a metre, so camera clearance and stand-ins are unaffected', () => {
    expect(MAX_WAVE_HEIGHT).toBeLessThanOrEqual(0.5);
    expect(MAX_WAVE_HEIGHT).toBeLessThan(MIN_CLEARANCE);
    let worst = 0;
    for (let i = 0; i < 4000; i++) {
      const a = i * 2.399963;
      const z = 1 - (2 * (i + 0.5)) / 4000;
      const r = Math.sqrt(1 - z * z);
      const p: [number, number, number] = [r * Math.cos(a) * PLANET_RADIUS, z * PLANET_RADIUS, r * Math.sin(a) * PLANET_RADIUS];
      worst = Math.max(worst, Math.abs(waveHeight(p, i * 0.37)));
    }
    expect(worst).toBeLessThanOrEqual(MAX_WAVE_HEIGHT + 1e-9);
  });

  it('are a coastal swell: 0.2-0.4 m high (crest to trough of the main sets), 8-25 m long', () => {
    for (const g of WAVE_GROUPS) {
      expect(2 * g[0].amp).toBeGreaterThanOrEqual(0.2);
      expect(2 * g[0].amp).toBeLessThanOrEqual(0.4);
      for (const w of g) {
        expect(w.length).toBeGreaterThanOrEqual(8);
        expect(w.length).toBeLessThanOrEqual(25);
      }
    }
  });

  it('cover the whole sphere: the two groups share out every direction', () => {
    for (const n of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.6, 0.64, 0.48]]) {
      const [a, b] = waveGroupWeights(n[0], n[1], n[2]);
      expect(a + b).toBeCloseTo(1, 9);
    }
  });
});
