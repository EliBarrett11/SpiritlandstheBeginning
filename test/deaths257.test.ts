/** Step 257 (Elliott, after the first online match): the dead lie down, and a Spiritcaller knocked over is not reported dead. */
import * as THREE from 'three/webgpu';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { drawFall, fallsAgain, poseOf, startFall, stepFall, type Fall } from '../src/render/fall';
import { PLANET_RADIUS_M as R } from '../src/sim/planetConstants';
import { ALIVE, CALLER, DEAD, DOWN, FLYING, ROLE_SHIELD, unitsFromCm, type Unit } from '../src/sim/units';
import { World } from '../src/sim/world';
import { Passings } from '../src/render/passing';
import { AlertFeed } from '../src/ui/alerts';
import { livingCaller, ownCaller } from '../src/ui/ownCaller';
import { assets } from './falls.helpers';

const q = new THREE.Quaternion(), feet = new THREE.Vector3(0, R, 0), flat = (): number => 0;
const fallOf = (why: 'shaken' | 'dies', pose: Float32Array, seed: number): Fall => {
  let s = seed;
  const rnd = (): number => ((s = (s * 48271) % 2147483647) / 2147483647) * 2 - 1;
  return startFall(assets, 'man', { why, pose, q, feet, scale: 1, land: feet.clone().normalize(), flyS: 0, wind: false, front: seed % 2 > 0, speed: 0, high: 0, rnd });
};
const go = (f: Fall, n: number, state: number, left: number): void => { for (let k = 0; k < n; k++) stepFall(f, 1 / 60, state, left, 0, feet, 1, flat, true); };
/** The height of the hips and the neck as drawn. */
const drawn = (f: Fall): number[] => { const p = drawFall(f, assets, 'man', q, feet, 1), at = assets.sexes.man.rig.at; return [p[at.pelvis * 8 + 5], p[at.neck_01 * 8 + 5]]; };

describe('step 257: the dead lie down', () => {
  it('killed at any moment of getting up, they go down again and stay down', () => {
    for (let seed = 1; seed <= 6; seed++) for (const frames of [2, 15, 30, 45]) {
      let f = fallOf('shaken', poseOf(assets, 'man', null), seed);
      go(f, 120, DOWN, 3);
      go(f, frames, DOWN, 0.8);
      drawFall(f, assets, 'man', q, feet, 1);
      expect(fallsAgain(DOWN, f)).toBe(true);
      f = fallOf('dies', f.pose, seed);
      go(f, 180, DEAD, 15);
      for (const h of drawn(f)) expect(h, `seed ${seed}, ${frames} frames up`).toBeLessThan(0.45);
    }
  });

  it('those who lie or fly already are left to fall as they were', () => {
    const f = fallOf('shaken', poseOf(assets, 'man', null), 3);
    go(f, 60, DOWN, 3);
    expect(fallsAgain(DOWN, f)).toBe(false);
    expect(fallsAgain(FLYING, f)).toBe(false);
    expect(fallsAgain(FLYING, null)).toBe(false);
    expect(fallsAgain(ALIVE, null)).toBe(true);
    expect(fallsAgain(DOWN, null)).toBe(true);
  });
});

/** Just enough of a page for the alerts to write on. */
const said: string[] = [];
const element = (): unknown => new Proxy({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, dataset: {} } as Record<string, unknown>, {
  get: (o, k) => (k in o ? o[k as string] : () => element()),
  set: (o, k, v) => { o[k as string] = v; if ((k === 'textContent' || k === 'innerHTML') && v) said.push(String(v)); return true; },
});
const G = globalThis as Record<string, unknown>, had = { document: G.document, window: G.window };
beforeAll(() => { G.document = { createElement: element, createTextNode: (t: string) => { said.push(t); return element(); }, body: element() }; G.window = { addEventListener() {} }; });
afterAll(() => { Object.assign(G, had); });

type Rules = { knock(u: Unit, src: readonly number[], dist: number): void; hurtUnit(t: Unit, dmg: number, from: Unit | null, src: readonly number[]): void };

describe('step 257: news of your Spiritcaller', () => {
  it('knocked over: no news; dead: told once', () => {
    const w = new World(5), rules = w.units as unknown as Rules;
    w.issue({ kind: 'spawnCaller', village: 0 });
    for (let k = 0; k < 40; k++) w.step();
    const her = w.units.list.find((u) => u.type === CALLER && u.village === 0)!;
    let now = 0;
    const alerts = new AlertFeed(w, () => 0, () => true, () => {}, () => {});
    // (Step 258: the feed is told by passing.ts.)
    const passings = new Passings(w, () => 0, () => true);
    const look = (): string => {
      said.length = 0;
      alerts.update((now += 1));
      const p = passings.update();
      for (const f of p.fallen) alerts.fallen(f, now);
      for (const b of p.returned) alerts.returned(b.at, now);
      return said.join('|');
    };
    look();
    const from = [her.p[0] + unitsFromCm(200), her.p[1], her.p[2]];
    rules.knock(her, from, unitsFromCm(250));
    const states = new Set<number>();
    for (let k = 0; k < 60; k++) {
      w.step();
      states.add(her.state);
      expect(look()).not.toMatch(/has fallen|has returned/);
      expect(livingCaller(w.units.list, 0)).toBe(her);
    }
    expect([...states].sort()).toEqual([ALIVE, FLYING, DOWN]);
    rules.hurtUnit(her, 1e6, null, from);
    expect(her.state).toBe(DEAD);
    w.step();
    expect(look()).toMatch(/Your Spiritcaller has fallen/);
    expect(look()).not.toMatch(/has fallen/);
    expect(livingCaller(w.units.list, 0)).toBeNull();
    expect(ownCaller(w.units.list, 0)).toBe(her);
  });

  it('a likeness of her that goes out is not her', () => {
    const her = { type: CALLER, village: 0, state: ALIVE, phantomT: 0 } as Unit, likeness = { ...her, state: DEAD, phantomT: 9 } as Unit;
    expect(ownCaller([her, likeness], 0)).toBe(her);
    expect(ownCaller([likeness], 0)).toBeNull();
    expect(ownCaller([{ ...her, role: ROLE_SHIELD, type: 0 } as Unit], 0)).toBeNull();
  });
});
