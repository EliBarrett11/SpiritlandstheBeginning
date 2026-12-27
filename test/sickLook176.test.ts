import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { FeverFx, type FeverSick } from '../src/render/feverFx';
import { FEVER_LOOK, lookNum } from '../src/render/spellLooks';
import { R } from '../src/render/terrainMath';
import type { FireFx } from '../src/render/fire';

/** Wisps a second over `n` sick people, `far` metres from the camera. */
function haze(n: number, far: number): number {
  let puffs = 0;
  const fire = { cloud: () => void puffs++ } as unknown as FireFx;
  const fx = new FeverFx(fire, () => {}, () => 0);
  const cam = new THREE.PerspectiveCamera();
  cam.position.set(0, R + far, 0);
  const sick: FeverSick[] = Array.from({ length: n }, (_, id) => ({ id, head: new THREE.Vector3(id * 0.01, R + 1.55, 0), face: new THREE.Vector3(1, 0, 0), pow: 1 }));
  for (let i = 0; i < 400; i++) fx.update(0.05, cam, [], [], sick, []);
  return puffs / 20;
}

describe('step 176: the sick can be told from the healthy', () => {
  it('a haze clings to each one, seen further off than the coughs', () => {
    // (100 m off there are no coughs: every puff is the haze.)
    expect(haze(20, 100)).toBeGreaterThan(20 * lookNum(FEVER_LOOK, 'hazeRate') * 0.7);
    expect(haze(20, 200)).toBe(0);
  });
  it('a sick crowd shares a fixed number of wisps', () => {
    expect(haze(300, 100)).toBeLessThan(lookNum(FEVER_LOOK, 'hazeMost') * 1.3);
  });
});
