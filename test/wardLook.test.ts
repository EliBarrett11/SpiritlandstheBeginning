/** Spirit Ward's look: its timing, the guardians' shapes, and what is drawn on whom. */
import * as THREE from 'three/webgpu';
import { beforeAll, describe, expect, it } from 'vitest';
import { WardFx } from '../src/render/wardFx';
import { FRAY_S, HOLD_S, SPIRIT_GONE, UNRAVEL_S, WEAVE_FROM, WEAVE_TO, guardAt, holdAt, mantleAt, ringAt, spiritAt } from '../src/render/wardRun';
import { KIND, PIVOTS, guardianGeometry } from '../src/render/wardShape';
import { PLANET_RADIUS_M as R } from '../src/sim/planetConstants';

describe('Spirit Ward: when things happen', () => {
  it('draws the ring first, then the guardian rises, breathes, bows and comes apart', () => {
    expect(ringAt(-0.9).drawn).toBe(0);
    expect(ringAt(0.1).drawn).toBe(1);
    expect(spiritAt(-0.6)).toBeNull();
    const top = spiritAt(0.7)!, low = spiritAt(1.45)!, end = spiritAt(SPIRIT_GONE)!;
    expect(top.rise).toBe(1); expect(top.breath).toBeGreaterThan(0.9); expect(top.melt).toBe(0);
    expect(low.bow).toBeGreaterThan(0.6);
    expect(end.melt).toBe(1);
    expect(spiritAt(SPIRIT_GONE + 0.1)).toBeNull();
  });
  it('weaves each mantle after the bow and frays it only at the end', () => {
    for (const own of [0, 0.3, 0.99]) {
      expect(mantleAt(WEAVE_FROM - 0.1, 28, own).weave).toBe(0);
      expect(mantleAt(WEAVE_TO + 0.3, 27, own).weave).toBe(1);
      expect(mantleAt(10, FRAY_S + 1, own).fray).toBe(0);
      expect(mantleAt(29, 0.2, own).fray).toBeGreaterThan(0.2);
    }
  });
  it('meets a blow at once and lets go again', () => {
    expect(guardAt(0.05).there).toBe(1);
    expect(guardAt(0.02).flare).toBeGreaterThan(0.8);
    expect(guardAt(1).there).toBe(0);
    expect(holdAt(0.2)).toBe(1);
    expect(holdAt(HOLD_S)).toBe(0);
  });
});

describe('Spirit Ward: the four guardians', () => {
  it.each([0, 1, 2, 3])('guardian %i is whole: finite, coated, with two eyes that turn with its head', (k) => {
    const g = guardianGeometry(k, 0.04), p = g.attributes.position, c = g.attributes.color, s = g.attributes.skinIndex, seen = [0, 0, 0, 0];
    let left = 0, right = 0;
    for (let i = 0; i < p.count; i++) {
      if (!Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i))) throw new Error('broken corner');
      const kind = Math.round(c.getX(i) * 4);
      seen[kind]++;
      if (kind === KIND.eye) { expect(s.getX(i)).toBe(2); if (p.getX(i) > 0) left++; else right++; }
    }
    for (const n of seen) expect(n).toBeGreaterThan(0);
    expect(left).toBeGreaterThan(20); expect(right).toBeGreaterThan(20);
    expect(PIVOTS[k].length).toBe(5);
    g.computeBoundingBox();
    expect(g.boundingBox!.max.y).toBeGreaterThan(1.7); expect(g.boundingBox!.max.y).toBeLessThan(2.6);
  });
});

describe('Spirit Ward: on its people', () => {
  let fx: WardFx, sparks = 0;
  const cam = new THREE.Object3D(), at = new THREE.Vector3(0, R, 0);
  const feet = (id: number): THREE.Vector3 => new THREE.Vector3(id * 1.5, R, 0).setLength(R);
  const warded = (t: number): { id: number; feet: THREE.Vector3; t: number; left: number; tribe: number }[] => [0, 1, 2].map((id) => ({ id, feet: feet(id), t, left: 30 - t, tribe: 1 }));
  const count = (name: string): number => ((fx.group.getObjectByName(name) as THREE.Mesh).geometry as THREE.InstancedBufferGeometry).instanceCount;
  const guardians = (): number => { let n = 0; fx.group.getObjectByName('ward-guardians')!.children.forEach((o) => { if (o.visible) n++; }); return n; };
  beforeAll(() => { cam.position.set(0, R + 30, 30); const g = guardianGeometry(1, 0.06); fx = new WardFx(() => { sparks++; }, () => 0, [null, g, null, null]); });
  it('shows its guardian and its threads, then a mantle and three shields each', () => {
    const ring = (t: number) => [{ id: 9, at, r: 5, t, last: 2, tribe: 1 }];
    fx.update(0.05, cam, warded(0.6), [], ring(0.6), [], []);
    expect(guardians()).toBe(1);
    for (let t = 0.65; t < 1.9; t += 0.05) fx.update(0.05, cam, warded(t), [], ring(t), [], []);
    expect(count('ward-threads')).toBeGreaterThan(10);
    for (let t = 1.9; t < 5; t += 0.05) fx.update(0.05, cam, warded(t), [], [], [], []);
    expect(guardians()).toBe(0);
    expect(count('ward-mantles')).toBe(3);
    expect(count('ward-shields')).toBe(9);
    expect(count('ward-threads')).toBe(0);
  });
  it('sparks at a blow; the guardian stands before one a spell would have thrown', () => {
    const from = feet(8); sparks = 0;
    fx.update(0.05, cam, warded(6), [], [], [{ id: 1, from, spell: false }], []);
    expect(sparks).toBeGreaterThan(10); expect(guardians()).toBe(0);
    fx.update(0.05, cam, warded(6.05), [], [], [{ id: 1, from, spell: true }], []);
    fx.update(0.05, cam, warded(6.1), [], [], [], []);
    expect(guardians()).toBe(1);
    for (let t = 0; t < HOLD_S + 0.1; t += 0.05) fx.update(0.05, cam, warded(6.2 + t), [], [], [], []);
    expect(guardians()).toBe(0);
  });
  it('unwinds into threads that go, leaving nothing behind', () => {
    for (let k = 0; k < 10; k++) fx.update(0.05, cam, [], [], [], [], []);
    expect(count('ward-threads')).toBeGreaterThan(5);
    for (let t = 0; t < UNRAVEL_S + 2; t += 0.05) fx.update(0.05, cam, [], [], [], [], []);
    expect(count('ward-threads') + count('ward-mantles') + count('ward-shields')).toBe(0);
  });
});
