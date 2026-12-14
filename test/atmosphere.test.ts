import { describe, expect, it } from 'vitest';
import {
  ATMO, buildSkyLightTable, buildTransmittanceTable, sampleTransmittance, skyRadiance, SKY_N, T_H, T_W, type Vec3,
} from '../src/render/atmosphere';
import { DEFAULT_HOUR, azimuthDeg, elevationDeg, sunDirection, wrapHour } from '../src/render/timeOfDay';

const table = buildTransmittanceTable();
const ground = ATMO.bottom + 0.5;
const sunAt = (elevDeg: number): Vec3 => {
  const e = (elevDeg * Math.PI) / 180;
  return [Math.cos(e), Math.sin(e), 0];
};

describe('atmosphere', () => {
  it('transmittance is between 0 and 1 everywhere', () => {
    expect(table.length).toBe(T_W * T_H * 4);
    for (let i = 0; i < table.length; i++) {
      if (i % 4 === 3) continue;
      expect(table[i]).toBeGreaterThanOrEqual(0);
      expect(table[i]).toBeLessThanOrEqual(1);
    }
  });

  it('the sun gets warmer (less blue against red) as it gets lower, and is dark below the horizon', () => {
    const t: Vec3 = [0, 0, 0];
    let lastRatio = Infinity;
    for (const elev of [80, 50, 30, 15, 8, 3]) {
      sampleTransmittance(table, ground, Math.sin((elev * Math.PI) / 180), t);
      const ratio = t[2] / t[0];
      expect(ratio).toBeLessThan(lastRatio);
      lastRatio = ratio;
    }
    // Overhead the sun is nearly white; near the horizon clearly orange.
    sampleTransmittance(table, ground, 1, t);
    expect(t[2] / t[0]).toBeGreaterThan(0.6);
    sampleTransmittance(table, ground, Math.sin((2 * Math.PI) / 180), t);
    expect(t[2] / t[0]).toBeLessThan(0.35);
    sampleTransmittance(table, ground, -0.3, t);
    expect(t[0] + t[1] + t[2]).toBe(0);
  });

  it('the sky is bluer at the zenith than at the horizon', () => {
    const p: Vec3 = [0, ground, 0];
    const s = sunAt(38);
    const zen = skyRadiance(table, p, [0, 1, 0], s);
    // Horizon looking away from the sun (so the sun's glow does not count).
    const hor = skyRadiance(table, p, [-0.999, 0.03, 0], s);
    expect(zen[2] / zen[0]).toBeGreaterThan(hor[2] / hor[0]);
    expect(zen[2]).toBeGreaterThan(zen[0]);
  });

  it('the sky light is brighter by day than at night, and lights up-facing ground most', () => {
    const sky = buildSkyLightTable(table);
    expect(sky.length).toBe(SKY_N * 12);
    const A = (row: number) => sky[row * 12 + 1];
    const B = (row: number) => sky[row * 12 + 5];
    const noonRow = SKY_N - 1;
    const nightRow = Math.round(((-0.5 + 1) / 2) * (SKY_N - 1));
    expect(A(noonRow)).toBeGreaterThan(A(nightRow) * 20);
    // Up-facing ground gets more sky light than down-facing (A + B > A - B) whenever the sun is up.
    for (let row = Math.ceil(SKY_N / 2); row < SKY_N; row++) expect(B(row)).toBeGreaterThan(0);
    // Blue sky: the ambient light is bluer than the sun.
    expect(sky[noonRow * 12 + 2]).toBeGreaterThan(sky[noonRow * 12]);
  });
});

describe('time of day', () => {
  const home: [number, number, number] = [0.3, 0.5, -0.81];

  it('the default hour puts the sun 38 degrees up in the south-west', () => {
    const s = sunDirection(home, DEFAULT_HOUR);
    expect(elevationDeg(home, s)).toBeCloseTo(38, 0);
    expect(azimuthDeg(home, s)).toBeGreaterThan(215);
    expect(azimuthDeg(home, s)).toBeLessThan(235);
  });

  it('setting the hour puts the sun at the right elevation', () => {
    const lat = (42 * Math.PI) / 180;
    for (const [hour, expected] of [[6, 0], [12, 48], [17, Math.asin(Math.cos(lat) * Math.cos((75 * Math.PI) / 180)) * 180 / Math.PI], [21, -Math.asin(Math.cos(lat) * Math.cos((45 * Math.PI) / 180)) * 180 / Math.PI]]) {
      expect(elevationDeg(home, sunDirection(home, hour))).toBeCloseTo(expected, 1);
    }
    expect(elevationDeg(home, sunDirection(home, 0))).toBeCloseTo(-48, 1);
    expect(wrapHour(-1)).toBe(23);
    expect(wrapHour(25.5)).toBe(1.5);
  });
});
