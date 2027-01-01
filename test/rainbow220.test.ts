/** Step 220: the rainbow stands in the storm's sunlit edge, stays there while the camera moves, and goes when it should. */
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { PLANET_RADIUS_M } from '../src/sim/planetConstants';
import { bowPlace, bowRain, bowSun, RainbowView } from '../src/render/rainbow';
import { depthIn, type FrontNow } from '../src/render/weatherLook';

const storm = (dir: [number, number, number] = [0, 1, 0]): FrontNow => ({ dir, radiusM: 75, strength: 1, way: [1, 0, 0], wet: 1, rain: 1, gaps: 0, cloud: 1, snow: 0, storm: 1, rare: 0, sand: 0, north: 0, soot: 0, white: 0, pour: 0, dry: 0, ghost: 0, gale: 0, hail: 0, squall: 0 });
const sunAt = (deg: number, round = 0): THREE.Vector3 => {
  const e = (deg * Math.PI) / 180;
  return new THREE.Vector3(-Math.cos(e) * Math.cos(round), Math.sin(e), Math.cos(e) * Math.sin(round));
};
const view = (rain = 1): RainbowView => new RainbowView({ ground: () => 3, rain: () => rain }, new THREE.CubeTexture());
const focus = new THREE.Vector3(0, 1, 0), camera = new THREE.Vector3(30, PLANET_RADIUS_M + 60, 40);
const play = (v: RainbowView, f: FrontNow[], sun: THREE.Vector3, seconds: number, cam = camera): void => {
  for (let t = 0; t < seconds; t += 0.1) v.update(f, focus, cam, sun, 0.1);
};

describe('the rainbow (step 220)', () => {
  it('needs the sun up but not high, and the rain of a storm', () => {
    expect([bowSun(-0.2), bowSun(0.05), bowSun(0.4), bowSun(0.95)]).toEqual([0, 0, 1, 0]);
    expect(bowRain(0.6)).toBe(1);
    expect(bowRain(-0.8)).toBe(0);
  });

  it('stands inside the edge of the rain, behind the storm, facing the sun and leaning back', () => {
    for (const round of [0, 1, 2, Math.PI]) {
      const f = storm(), sun = sunAt(30, round), { at, face } = bowPlace(f, sun);
      const depth = depthIn(f, at.toArray());
      expect(depth).toBeGreaterThan(0.4);
      expect(depth).toBeLessThan(0.8);
      expect(at.length()).toBeCloseTo(1, 6);
      expect(face.length()).toBeCloseTo(1, 6);
      expect(face.dot(sun)).toBeGreaterThan(0.95);
      expect(face.dot(at)).toBeGreaterThan(0);
    }
  });

  it('does not move or turn, whatever the camera does and however the storm drifts', () => {
    const v = view(), sun = sunAt(30);
    play(v, [storm()], sun, 10);
    expect(v.info.on).toBeCloseTo(1, 3);
    const was = v.mesh.matrix.toArray();
    for (let k = 0; k < 20; k++) {
      const a = k / 3, d = (k * 0.5) / PLANET_RADIUS_M;
      play(v, [storm([Math.sin(d), Math.cos(d), 0])], sun, 0.5, new THREE.Vector3(Math.cos(a) * 60, PLANET_RADIUS_M + 20 + k * 5, Math.sin(a) * 60));
      expect(v.mesh.matrix.toArray()).toEqual(was);
    }
    expect(v.info.on).toBeGreaterThan(0.9);
  });

  it('fades softly once the storm has gone or the sun has turned, then rests before the next', () => {
    const v = view(), sun = sunAt(30);
    play(v, [storm()], sun, 10);
    play(v, [], sun, 3);
    expect(v.info.on).toBeGreaterThan(0.2);
    expect(v.info.on).toBeLessThan(0.9);
    play(v, [], sun, 6);
    expect(v.mesh.visible).toBe(false);
    play(v, [storm()], sun, 10);
    expect(v.mesh.visible).toBe(false);
    play(v, [storm()], sun, 25);
    expect(v.info.on).toBeCloseTo(1, 3);
    play(v, [storm()], sunAt(30, 1), 9);
    expect(v.mesh.visible).toBe(false);
  });

  it('is not there at night, where no rain falls, or from the planet view', () => {
    const night = view(), dry = view(0), high = view();
    play(night, [storm()], sunAt(-10), 10);
    play(dry, [storm()], sunAt(30), 10);
    play(high, [storm()], sunAt(30), 10, new THREE.Vector3(0, PLANET_RADIUS_M + 500, 0));
    for (const v of [night, dry, high]) expect(v.mesh.visible).toBe(false);
  });
});
