import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { calledGlow } from '../src/render/callFx';
import { birdAt, BIRD_FEATHERS, putBird, type BirdPose, wing } from '../src/render/feathers';
import { R } from '../src/render/terrainMath';

const at = (m: number): THREE.Vector3 => new THREE.Vector3(Math.sin(m / R), 0, Math.cos(m / R)).multiplyScalar(R + 1);
const pose = (o: Partial<BirdPose> = {}): BirdPose => ({ at: new THREE.Vector3(0, 0, R), fwd: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 0, 1), beat: 0, fold: 0, span: 4, bright: 1, gone: 0, ...o });

describe("Call of Kin's look", () => {
  it('flies the bird from her hand to the very spot, over the ground all the way, without a jump', () => {
    for (const d of [4, 20, 58]) {
      const from = at(0), to = at(d).setLength(R), p = new THREE.Vector3(), q = new THREE.Vector3();
      birdAt(from, to, 0, p);
      expect(p.distanceTo(from)).toBeLessThan(0.01);
      let far = 0;
      for (let i = 1; i <= 400; i++) {
        birdAt(from, to, i / 400, q);
        far = Math.max(far, q.distanceTo(p));
        expect(q.length()).toBeGreaterThan(R);
        p.copy(q);
      }
      expect(far).toBeLessThan((d + 45) / 400 * 3);
      expect(p.distanceTo(to)).toBeLessThan(0.5);
    }
  });

  it('comes round over the place before it dives', () => {
    const p = new THREE.Vector3();
    expect(birdAt(at(0), at(50), 0.4, p).circling).toBe(0);
    expect(birdAt(at(0), at(50), 0.95, p).circling).toBeGreaterThan(0.5);
  });

  it('spreads its wings evenly to about its span, and tucks them for the dive', () => {
    const J = (): THREE.Vector3[] => Array.from({ length: 4 }, () => new THREE.Vector3()), F = [0, 1, 2].map(() => new THREE.Vector3());
    const l = J(), r = J(), t = J();
    wing(pose(), -1, l, F);
    wing(pose(), 1, r, F);
    expect(l[3].y).toBeCloseTo(-r[3].y, 6);
    wing(pose({ fold: 1 }), 1, t, F);
    expect(Math.abs(t[3].y)).toBeLessThan(Math.abs(r[3].y) * 0.75);
    let n = 0, wide = 0;
    putBird(pose(), (x, along, _f, len) => { n++; expect(Number.isFinite(x.x + along.x)).toBe(true); wide = Math.max(wide, Math.abs(x.y + along.clone().normalize().y * len)); });
    expect(n).toBe(BIRD_FEATHERS);
    expect(wide * 2).toBeGreaterThan(3);
    expect(wide * 2).toBeLessThan(5.2);
  });

  it("gives each called one its tribe's own number, spreading then fading, and nothing after", () => {
    for (const tribe of [0, 1, 2, 3]) {
      let was = 0;
      for (let left = 2.5; left >= -1.8; left -= 0.1) {
        const g = calledGlow(tribe, left, 2.5, 1.8);
        expect(Math.floor(g)).toBe(6 + tribe);
        expect(g).toBeGreaterThanOrEqual(was);
        was = g;
      }
      expect(calledGlow(tribe, -1.9, 2.5, 1.8)).toBe(0);
    }
  });
});
