import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { type Piece, stepPiece } from '../src/render/debris';
import { swellRings } from '../src/render/levelFx';
import { LEVEL_LOOK, lookNum } from '../src/render/spellLooks';
import { BACK, setSwells, type Swell, swellAt } from '../src/render/swell';
import { R } from '../src/render/terrainMath';
import { LAND } from '../src/sim/spells';

const LV = LAND.level, last = LV.ticks / 10, outer = (LV.radiusCm + LV.edgeCm) / 100;
const n = (k: string): number => lookNum(LEVEL_LOOK, k);
const ringsAt = (t: number): [number, number][] => swellRings(t, last, outer, n('swell'), n('swellTime'), n('swellGap'));
const white = new THREE.Color(1, 1, 1);
const swell = (rings: [number, number][]): Swell => ({ at: new THREE.Vector3(0, 0, R), e1: new THREE.Vector3(1, 0, 0), outer, flat: LV.radiusCm / 100, rings, seams: 0, shiver: 0, mark: 0, press: 0, drawn: 0 });

describe("Level Ground's look", () => {
  afterEach(() => setSwells([], 0, white, white));

  it('runs its swells out from the middle to the rim, and lies flat when the rules are done', () => {
    let most = 0;
    for (let t = 0; t <= last; t += 0.05) {
      const now = ringsAt(t), next = ringsAt(t + 0.05);
      now.forEach(([r, h], k) => {
        most = Math.max(most, h);
        expect(r).toBeLessThanOrEqual(outer);
        if (h > 0 && next[k][1] > 0) expect(next[k][0]).toBeGreaterThan(r);
      });
    }
    expect(most).toBeGreaterThan(n('swell') * 0.9);
    for (const t of [0, last, last + 1]) expect(ringsAt(t).every(([, h]) => h === 0)).toBe(true);
  });

  it('carries people up on a crest, and leaves everyone further off alone', () => {
    expect(swellAt(0, 0, 1, R)).toBe(0);
    setSwells([swell([[4, 0.6]])], 0, white, white);
    const at = (m: number): number => swellAt(Math.sin(m / R), 0, Math.cos(m / R), R);
    expect(at(4)).toBeGreaterThan(0.4);
    expect(at(0)).toBeLessThan(at(4) / 4);
    expect(at(outer + BACK + 1)).toBe(0);
    expect(swellAt(0, 0, -1, R)).toBe(0);
    // No step in the ground: a hand's breadth changes it by less than a hand.
    for (let m = 0; m < 12; m += 0.1) expect(Math.abs(at(m + 0.1) - at(m))).toBeLessThan(0.1);
  });

  it('hangs its stones over the ground and drops them when it is done', () => {
    const p: Piece = { x: new THREE.Vector3(0, 0, R), v: new THREE.Vector3(), q: new THREE.Quaternion(), axis: new THREE.Vector3(1, 0, 0), spin: 1, size: new THREE.Vector3(0.1, 0.1, 0.1), age: 0, life: 9, rest: false, bounce: 0.2, drag: 0.1, hang: { high: 0.7, until: 4 } };
    const step = (s: number): void => { for (let t = 0; t < s; t += 1 / 60) stepPiece(p, 1 / 60, () => 0); };
    step(3);
    expect(p.x.length() - R).toBeGreaterThan(0.5);
    expect(p.x.length() - R).toBeLessThan(1);
    step(4);
    expect(p.x.length() - R).toBeLessThan(0.2);
  });
});
