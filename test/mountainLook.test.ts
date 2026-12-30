/**
 * Fire Mountain's new look (step 256): when its parts happen, and that they come and go with the rules' mountain.
 */
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { AFTER, CAST_S, PALM, RISE_S, ash, buried, foot, head, heat, hush, pour, roof, run, split, thin } from '../src/render/fireRun';
import { MountainFx, type MountainBomb, type MountainNow } from '../src/render/mountainFx';
import type { FireFx } from '../src/render/fire';
import type { FireSource } from '../src/render/fireLight';
import { VolcanicMap } from '../src/render/volcanic';
import { spellSight } from '../src/render/spellSight';

const LAST = 20;
const fire = new Proxy({}, { get: () => () => undefined }) as unknown as FireFx;
const spot = (x: number, z: number): THREE.Vector3 => new THREE.Vector3(x / 200, 1, z / 200).normalize();
const at = spot(0, 0);
function made(): { fx: MountainFx; burnt: number[]; step: (casts: Parameters<MountainFx['update']>[2], m: MountainNow[], b?: MountainBomb[]) => FireSource[] } {
  const burnt: number[] = [], fx = new MountainFx(fire, () => undefined, () => 3, () => 1, () => [], (key) => { burnt.push(key); });
  const cam = new THREE.PerspectiveCamera();
  cam.position.set(30, 225, 30); cam.lookAt(0, 203, 0); cam.updateMatrixWorld();
  return { fx, burnt, step: (c, m, b = []) => { const src: FireSource[] = []; fx.update(0.1, cam, c, m, b, src); return src; } };
}

describe('Fire Mountain: its timing', () => {
  it('the crack starts at her palm and is at the spot as the land begins to rise', () => {
    expect(run(PALM)).toBe(0);
    expect(run(CAST_S)).toBe(1);
    for (let c = 0; c < CAST_S; c += 0.05) expect(run(c + 0.05)).toBeGreaterThanOrEqual(run(c));
  });
  it('holds its breath just before the blast, and only then', () => {
    expect(hush(1)).toBe(0);
    expect(hush(RISE_S - 0.1)).toBe(1);
    expect(hush(RISE_S)).toBe(0);
    expect(heat(RISE_S - 0.1, LAST)).toBeLessThan(heat(RISE_S - 0.8, LAST));
  });
  it('pours while the rules pour, then the pillar lifts off, the roof thins and it all cools', () => {
    expect(pour(-1, LAST)).toBe(0);
    expect(pour(10, LAST)).toBe(1);
    expect(pour(LAST + 3, LAST)).toBe(0);
    expect(head(5)).toBeGreaterThan(30);
    expect(roof(10)).toBeGreaterThan(0.9);
    expect(foot(10, LAST)).toBe(0);
    expect(foot(LAST + 12, LAST)).toBeGreaterThan(20);
    expect(thin(LAST + 22, LAST)).toBe(1);
    expect(ash(15, LAST)).toBe(1);
    expect(heat(RISE_S + LAST + 45, LAST)).toBeCloseTo(0);
    expect(split(1.5)).toBeGreaterThan(1);
    expect(buried(1, 14)).toBe(1);
  });
});

describe('Fire Mountain: what is drawn', () => {
  it('goes from the crack to the pillar and leaves nothing behind', () => {
    const { fx, step } = made();
    step([{ key: 1, palm: spot(28, 0).multiplyScalar(203), at, t: 1.8, last: CAST_S }], []);
    expect(fx.counts.seg).toBeGreaterThan(10);
    step([], [{ id: 5, at, t: 1, erupt: -1, last: LAST }]);
    expect(fx.counts.mounts).toBe(1);
    expect(fx.shake).toBeGreaterThanOrEqual(0);
    const src = step([], [{ id: 5, at, t: 6, erupt: 3, last: LAST }]);
    expect(src.length).toBeGreaterThan(0);
    // (The rules forget it soon after the lava has stopped; its smoke and glow live on, then go.)
    for (let k = 0; k < (LAST + AFTER) * 10 + 20; k++) step([], []);
    expect(fx.counts.mounts).toBe(0);
    expect(fx.counts.seg).toBe(0);
  }, 20000);
  it('turns the land to rock only as far as it has broken', () => {
    const map = new VolcanicMap(), pos = new Int32Array([1e6, 0, 0, 1e6, 1e5, 0]), rock = new Uint8Array([1, 1]), heat = new Int16Array(2), red = (): number[] => (map as unknown as { images: { image: { data: unknown } }[] }).images.map((t) => (t.image.data as Uint8Array).reduce((n, v, i) => n + (i % 4 === 0 && v > 0 ? 1 : 0), 0));
    const paint = (now: number, out: number | null): number => { map.rising = out === null ? [] : [{ x: 1, y: 0, z: 0, out }]; map.update(now, 1, pos, rock, heat, 100, [0, 1]); return red().reduce((a, b) => a + b, 0); };
    const first = paint(1000, 5), all = paint(1100, 25);
    expect(first).toBeGreaterThan(0);
    expect(all).toBeGreaterThan(first);
    expect(paint(1200, 5)).toBe(all); // (what is bare stays bare)
    expect(paint(1300, null)).toBe(all);
  });
  it('shows nothing, lights nothing and dims nothing where the player does not see', () => {
    const { fx, step } = made(), was = spellSight.sees;
    spellSight.sees = () => false;
    try {
      for (const e of [-1, 0.2, 5, 12]) expect(step([], [{ id: 5, at, t: e < 0 ? 1 : 3 + e, erupt: e, last: LAST }], [{ id: 9, from: at, to: spot(20, 0), k: 0.5, fly: 2 }])).toEqual([]);
      expect(fx.gloom).toBe(0);
      const drawn: string[] = [];
      fx.group.traverseVisible((o) => { if ('geometry' in o && /split|column|shell|plate|slab/.test(o.name)) drawn.push(o.name); });
      expect(drawn).toEqual([]);
    } finally { spellSight.sees = was; }
  });
  it('its burning rocks set the grass alight where they land, in four places at most', () => {
    const { burnt, step } = made(), m: MountainNow = { id: 5, at, t: 8, erupt: 5, last: LAST };
    for (let k = 0; k < 12; k++) {
      const to = spot(Math.cos(k) * 30, Math.sin(k) * 30);
      step([], [m], [{ id: 100 + k, from: at, to, k: 0.5, fly: 2 }]);
      step([], [m], []);
    }
    expect(burnt.length).toBe(12);
    expect(new Set(burnt).size).toBeLessThanOrEqual(4);
  });
});
