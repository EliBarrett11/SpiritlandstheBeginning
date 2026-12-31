/**
 * Step 265 (Elliott): an Emberthrower on a Watch Tower throws down from the top of it, not from the ground at its foot.
 */
import * as THREE from 'three/webgpu';
import { expect, it } from 'vitest';
import { TOWER } from '../src/sim/buildings';
import { WAR } from '../src/sim/economy';
import { ROLE_EMBER, ROLE_SHIELD, type Ball } from '../src/sim/units';
import { ballPath } from '../src/render/combatFx';
import { hutFrame } from '../src/render/hutFrame';
import { TW } from '../src/render/lodgeKit';
import { finishedLodge, matchWorld } from './train10b.helpers';

it('the fireballs leave from the middle of the platform; on the ground nothing changes', () => {
  const w = matchWorld(1, 8, 0, 0);
  const b = finishedLodge(w, TOWER);
  const [ember, foe] = w.units.list.filter((u) => u.village === 0);
  ember.role = ROLE_EMBER;
  foe.role = ROLE_SHIELD;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const throwNow = (): readonly Ball[] => { const U = w.units as any; U.balls.length = 0; U.throwFire(ember, foe, foe.p); return [...U.balls]; };
  for (const x of throwNow()) expect([x.fromFloor, x.fromTop]).toEqual([undefined, undefined]);
  ember.tower = b.id;
  ember.onTower = true;
  const balls = throwNow();
  expect(balls.length).toBe(2);
  for (const x of balls) {
    // As high as the thrower is drawn (main.ts), and in the same place.
    expect(x.fromFloor).toBeCloseTo(b.levelCm + TW.deck * 100, 6);
    const top = new THREE.Vector3(...x.fromTop!).normalize(), mid = new THREE.Vector3(...hutFrame(b).dir).normalize();
    expect(top.distanceTo(mid) * 200).toBeLessThan(0.2);
    expect(x.from).toEqual([...ember.p]);
  }
  expect(WAR.towerDeckCm).toBeCloseTo(TW.deck * 100, 6);
});

it('they clear the railing, only ever go down after it, and land where they should', () => {
  const R = 200, deck = R + TW.deck;
  for (const far of [4, 8, 14, 20]) {
    const a = new THREE.Vector3(0, deck + 1.3, 0), z = new THREE.Vector3(Math.sin(far / R), Math.cos(far / R), 0).multiplyScalar(R + 0.9);
    let last = Infinity;
    for (let k = 0; k <= 1.0001; k += 0.01) {
      const p = ballPath(a, z, 1, k, true, new THREE.Vector3()), high = p.length() - deck;
      if (p.x <= TW.half + 0.05) expect(high).toBeGreaterThan(TW.rail);
      if (k > 0.5) expect(high).toBeLessThan(last);
      last = high;
    }
    expect(ballPath(a, z, 1, 1, true, new THREE.Vector3()).distanceTo(z)).toBeLessThan(1e-6);
  }
});
