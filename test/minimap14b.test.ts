// Step 14b: the minimap's projection (round view of the planet round the camera, camera forward up the map).
import { describe, expect, it } from 'vitest';
import { CAP_RAD, dirToMap, groundColour, mapFrame, mapToDir } from '../src/ui/minimapMath';

describe('Step 14b: minimap projection', () => {
  const F = mapFrame([0.3, 0.8, 0.52], [0, 0.2, -1]);

  it('the centre is the camera focus and forward is up the map', () => {
    const c = dirToMap(F, F.c);
    expect(Math.hypot(c.x, c.y)).toBeLessThan(1e-9);
    const ahead = dirToMap(F, [F.c[0] + F.f[0] * 0.1, F.c[1] + F.f[1] * 0.1, F.c[2] + F.f[2] * 0.1]);
    expect(ahead.y).toBeGreaterThan(0);
    expect(Math.abs(ahead.x)).toBeLessThan(1e-9);
    const right = dirToMap(F, [F.c[0] + F.r[0] * 0.1, F.c[1] + F.r[1] * 0.1, F.c[2] + F.r[2] * 0.1]);
    expect(right.x).toBeGreaterThan(0);
  });

  it('map to direction and back round-trips inside the disc', () => {
    for (let k = 0; k < 200; k++) {
      const a = k * 2.399, r = Math.sqrt((k + 0.5) / 200) * 0.99;
      const x = Math.cos(a) * r, y = Math.sin(a) * r;
      const d = mapToDir(F, x, y)!;
      expect(Math.hypot(...d)).toBeCloseTo(1, 9);
      const m = dirToMap(F, d);
      expect(m.inside).toBe(true);
      expect(m.x).toBeCloseTo(x, 6);
      expect(m.y).toBeCloseTo(y, 6);
    }
  });

  it('distance from the centre is the angle round the planet; the rim is 100 degrees', () => {
    const d = mapToDir(F, 0, 1)!;
    const ang = Math.acos(d[0] * F.c[0] + d[1] * F.c[1] + d[2] * F.c[2]);
    expect(ang).toBeCloseTo(CAP_RAD, 9);
    expect(mapToDir(F, 0.8, 0.8)).toBeNull();
    const back = dirToMap(F, [-F.c[0], -F.c[1], -F.c[2]]);
    expect(back.inside).toBe(false);
  });

  it('sea is blue, deep sea darker, land green, peaks pale', () => {
    const rgb = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
    const [sr, , sb] = rgb(groundColour(-3, 1));
    expect(sb).toBeGreaterThan(sr);
    expect(rgb(groundColour(-30, 1))[2]).toBeLessThan(sb);
    const [lr, lg] = rgb(groundColour(6, 1));
    expect(lg).toBeGreaterThan(lr);
    expect(rgb(groundColour(40, 1))[0]).toBeGreaterThan(190);
  });
});
