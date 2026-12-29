import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { EACH, HALF, halfAt, pointOn, rowsOf, RUN } from '../src/render/pathGround';
import { landsAt, layout, risen, slabPose } from '../src/render/pathSlabs';
import { rampHeight, RAMP_STRIDE } from '../src/render/ramps';
import { RISE_LOOK, lookNum } from '../src/render/spellLooks';
import { R } from '../src/render/terrainMath';
import { LAND } from '../src/sim/spells';

const n = (k: string): number => lookNum(RISE_LOOK, k);
const ends = (L: number): { a: THREE.Vector3; b: THREE.Vector3 } => {
  const h = Math.asin(L / 2 / R);
  return { a: new THREE.Vector3(-Math.sin(h), 0, Math.cos(h)).multiplyScalar(R), b: new THREE.Vector3(Math.sin(h), 0, Math.cos(h)).multiplyScalar(R) };
};

describe("Rising Path's look", () => {
  it('lays its slabs side by side over the whole top, and none beyond it', () => {
    for (const L of [6, 25, 60]) {
      const slabs = layout(L, n('slabHigh'), n('slabThick'));
      expect(Math.abs(slabs.length - rowsOf(L) * 3)).toBeLessThan(5);
      for (const c of [0, 1, 2]) {
        const lane = slabs.filter((k) => k.col === c);
        expect(lane[0].s - lane[0].len / 2).toBeCloseTo(0.03, 5);
        expect(lane.at(-1)!.s + lane.at(-1)!.len / 2).toBeCloseTo(L - 0.03, 5);
        lane.forEach((k, i) => {
          if (i) expect(k.s - k.len / 2).toBeCloseTo(lane[i - 1].s + lane[i - 1].len / 2 + 0.06, 5);
          expect(k.len).toBeGreaterThan(0.8);
          expect(k.wid).toBeGreaterThan(1);
          expect(Math.abs(k.w) + k.wid / 2).toBeLessThan(HALF + 0.01);
        });
      }
    }
  });

  it('puts them on the path as the ground is drawn, all along it', () => {
    const L = 58, p = ends(L), list = new Float64Array(RAMP_STRIDE);
    list.set([p.a.x, p.a.y, p.a.z, p.b.x, p.b.y, p.b.z, 5, 5, 999]);
    const at = new THREE.Vector3(), h = (s: number, w: number): number => { pointOn(p, s, w, at); return rampHeight(list, 0, at.x, at.y, at.z, -6); };
    for (let s = 1; s < L; s += 3) {
      for (const side of [-1, 1]) {
        expect(h(s, side * (halfAt(s, L) - 0.15))).toBeCloseTo(5, 1);
        expect(h(s, side * (halfAt(s, L) + 0.8))).toBeLessThan(4);
      }
    }
  });

  it('starts each slab under the ground, throws it up, and has it in its place when the ground is', () => {
    for (const q of layout(40, n('slabHigh'), n('slabThick'))) {
      expect(slabPose(q, 0, 2)).toBeNull();
      let most = -9, before: number | null = null;
      for (let x = 0; x < landsAt(q) + 1; x += 1 / 60) {
        const s = slabPose(q, x, 2);
        if (!s) continue;
        if (before !== null) expect(Math.abs(s.up - before)).toBeLessThan(0.75);
        else expect(s.up).toBeLessThan(-q.thick + 0.3);
        before = s.up;
        most = Math.max(most, s.up);
      }
      expect(most).toBeGreaterThan(q.high * 0.95);
      expect(most).toBeLessThan(2.6);
      const rest = slabPose(q, landsAt(q) + 0.8, 2)!;
      expect(Math.abs(rest.up)).toBeLessThan(0.06);
      expect(rest.tilt).toBe(0);
      expect(slabPose(q, 20, 2)).toBeNull();
    }
  });

  it('keeps time with the rules', () => {
    expect(RUN + EACH).toBeCloseTo(LAND.bridge.riseTicks / 10, 5);
    expect(risen(0)).toBe(0);
    expect(risen(EACH)).toBe(1);
  });
});
