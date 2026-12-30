import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { otherWhirls } from '../src/render/blast';
import { DrakeFx, type DrakeCast, type DrakeNow } from '../src/render/drakeFx';
import { otherDusks } from '../src/render/eclipse';
import type { FireFx } from '../src/render/fire';

// Step 252: the Night Drake comes out of a tear in the air and goes back through one; its fire takes in the grass; everything ends.
const R = 200, up = (a: number): THREE.Vector3 => new THREE.Vector3(Math.sin(a), Math.cos(a), 0).multiplyScalar(R), way = (a: number): THREE.Vector3 => new THREE.Vector3(Math.cos(a), -Math.sin(a), 0);
function stage(): { fx: DrakeFx; burnt: { key: number; p: THREE.Vector3 }[]; run: (s: number, casts: (t: number) => DrakeCast[], now: (t: number) => DrakeNow[], down?: number[]) => void; tears: () => THREE.Object3D[] } {
  const none = (): void => undefined, fire = new Proxy({}, { get: () => none }) as unknown as FireFx, burnt: { key: number; p: THREE.Vector3 }[] = [], camera = new THREE.PerspectiveCamera();
  camera.position.set(0, R + 25, 40);
  const fx = new DrakeFx(none, () => 0, fire, () => 1, (key, _mid, p) => burnt.push({ key, p: p.clone() }));
  const run = (s: number, casts: (t: number) => DrakeCast[], now: (t: number) => DrakeNow[], down: number[] = []): void => {
    for (let t = 0; t < s; t += 1 / 60) { otherDusks.length = otherWhirls.length = 0; fx.update(1 / 60, camera, casts(t), now(t), down); }
  };
  return { fx, burnt, run, tears: () => fx.group.children.filter((o) => o.name === 'night-drake-tear' && o.visible) };
}
const cast = (t: number): DrakeCast[] => [{ key: 7, village: 0, feet: up(0), to: up(0.12), t, k: Math.max(0, (t - 1.9) / 1.1) }];
const flying = (t: number, o: Partial<DrakeNow> = {}): DrakeNow[] => [{ id: 3, village: 0, at: up(0.12 + t * 0.04), to: way(0.12 + t * 0.04), foe: null, how: 0, t, left: 200, struck: -1, prey: 0, fire: -1, life: 1, hurt: -1, ...o }];
const nobody = (): never[] => [];

describe('Night Drake', () => {
  it('comes through a tear that draws shut behind it, and goes back through another', () => {
    const { fx, run, tears } = stage();
    // (It is not open before the claws have cut.)
    run(0.4, cast, nobody);
    expect(tears().length).toBe(1);
    expect((fx as unknown as { tears: { shut: number }[] }).tears.every((y) => y.shut === 0)).toBe(true);
    run(0.8, (t) => cast(t + 0.4), nobody);
    expect(tears().length).toBe(1);
    expect(otherDusks.length).toBe(1);
    run(3, (t) => cast(Math.min(3, t + 1.2)).filter(() => t < 1.8), (t) => (t < 1.8 ? [] : flying(t - 1.8)));
    run(3, nobody, (t) => flying(t + 1.2));
    expect(tears().length).toBe(0);
    expect(fx.counts.drakes).toBe(1);
    run(1, nobody, nobody);
    expect(tears().length).toBe(1);
    run(6, nobody, nobody);
    expect(tears().length).toBe(0);
    expect(fx.counts.drakes).toBe(0);
  });
  it('sets the grass alight where its breath strikes, one place for each breath', () => {
    const { burnt, run } = stage();
    run(2, nobody, (t) => flying(t));
    expect(burnt.length).toBe(0);
    run(1.8, nobody, (t) => flying(t + 2, { fire: t }));
    run(2, nobody, (t) => flying(t + 3.8));
    expect(burnt.length).toBeGreaterThan(8);
    expect(new Set(burnt.map((b) => b.key)).size).toBe(1);
    for (const b of burnt) expect(Math.abs(b.p.length() - R)).toBeLessThan(1);
  });
  it('beats the grass down when it is low, and crashes and burns away when shot', () => {
    const { fx, burnt, run } = stage();
    run(3, nobody, (t) => flying(t));
    expect(otherWhirls.length).toBeGreaterThan(0);
    run(12, nobody, nobody, [3]);
    expect(burnt.length).toBeGreaterThan(0);
    expect(fx.counts.drakes).toBe(0);
  });
  it('is gone at once when her call is broken off', () => {
    const { fx, run, tears } = stage();
    run(1.4, cast, nobody);
    run(2, nobody, nobody);
    expect(fx.counts.drakes).toBe(0);
    expect(tears().length).toBe(0);
  });
});
