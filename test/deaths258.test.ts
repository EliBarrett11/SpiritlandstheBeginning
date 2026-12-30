/** Step 258 (Elliott: a Spiritcaller's death should feel like a special moment): who is told what, and when; how the dead fall and go. */
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { drawFall, drivenBy, poseOf, startFall, stepFall, type Fall } from '../src/render/fall';
import { packDrain } from '../src/render/people';
import { BREAK_S, descent, type Fallen, GONE_S, Passings, pillar, remains, UP_S, wave, WAVE_S } from '../src/render/passing';
import { COMBAT } from '../src/sim/economy';
import { PLANET_RADIUS_M as R } from '../src/sim/planetConstants';
import { CALLER, DEAD, type Unit } from '../src/sim/units';
import { World } from '../src/sim/world';
import { EFFECT_NAMES, THROUGH } from '../src/ui/effects';
import { DARK_S, darkness, Farewell } from '../src/ui/farewell';
import { assets } from './falls.helpers';

type Rules = { hurtUnit(t: Unit, dmg: number, from: Unit | null, src: readonly number[]): void };

describe('step 258: who has fallen, and to whom', () => {
  it('told once, with the slayer and the mana taken; and once when she is back', () => {
    const w = new World(5), rules = w.units as unknown as Rules;
    for (const village of [0, 1]) w.issue({ kind: 'spawnCaller', village });
    for (let k = 0; k < 40; k++) w.step();
    const [mine, theirs] = [0, 1].map((v) => w.units.list.find((u) => u.type === CALLER && u.village === v)!);
    let seen = false;
    const p = new Passings(w, () => 0, () => seen);
    expect(p.update()).toEqual({ fallen: [], returned: [] });
    rules.hurtUnit(theirs, 1e6, mine, mine.p);
    expect(theirs.state).toBe(DEAD);
    w.step();
    const { fallen } = p.update();
    expect(fallen).toHaveLength(1);
    expect(fallen[0]).toMatchObject({ id: theirs.id, village: 1, by: 0, drowned: false, seen: false, milli: w.units.plunders.at(-1)?.milli ?? 0 });
    for (let k = 0; k < 10; k++) { w.step(); expect(p.update().fallen).toHaveLength(0); }
    // Your own is always seen.
    rules.hurtUnit(mine, 1e6, null, theirs.p);
    w.step();
    expect(p.update().fallen).toMatchObject([{ village: 0, by: -1, seen: true }]);
    // Back again (put there by hand: a bare world has no Spirit Circle).
    seen = true;
    for (let k = 0; k < COMBAT.bodyTicks + 5; k++) { w.step(); p.update(); }
    w.issue({ kind: 'spawnCaller', village: 1 });
    const back: unknown[] = [];
    for (let k = 0; k < 10; k++) { w.step(); back.push(...p.update().returned); }
    expect(back).toMatchObject([{ village: 1, seen: true }]);
  });

  it('a match just loaded tells nothing of the dead lying there', () => {
    const w = new World(5), rules = w.units as unknown as Rules;
    w.issue({ kind: 'spawnCaller', village: 0 });
    for (let k = 0; k < 40; k++) w.step();
    rules.hurtUnit(w.units.list.find((u) => u.type === CALLER)!, 1e6, null, [1, 0, 0]);
    const p = new Passings(w, () => 0, () => true);
    for (let k = 0; k < 5; k++) { w.step(); expect(p.update().fallen).toHaveLength(0); }
  });
});

describe('step 258: how it is told', () => {
  const run = (f: Partial<Fallen>, near = 1): { played: string[]; told: number; awaited: number; dulled: number; hushed: number } => {
    const o = { played: [] as string[], told: 0, awaited: 0, dulled: 0, hushed: 0 };
    const had = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = { createElement: () => ({ style: {}, remove() {} }), body: { appendChild() {} } };
    const F = new Farewell({ player: () => 0, play: (w, at) => o.played.push(w + (at ? '@' : '')), near: () => near, hush: () => o.hushed++, dull: () => o.dulled++, tell: () => o.told++, await: () => o.awaited++, back: () => {} });
    F.fell({ id: 1, village: 1, by: 0, at: [0, 1, 0], drowned: false, milli: 0, seen: true, ...f });
    for (let t = 0; t < 6; t += 0.05) F.update(0.05);
    (globalThis as { document?: unknown }).document = had;
    return o;
  };
  it('one you felled: her staff, her spirit, drum and horn', () => {
    expect(run({})).toEqual({ played: ['staffbreak@', 'spiritout@', 'triumph'], told: 1, awaited: 0, dulled: 0, hushed: 1 });
    // Felled out of sight (a fire left burning): you know that you did it, not where.
    expect(run({ seen: false })).toEqual({ played: ['triumph'], told: 1, awaited: 0, dulled: 0, hushed: 1 });
  });
  it('yours: the world dulled, then where and when she returns', () => {
    expect(run({ village: 0, by: 1 })).toEqual({ played: ['staffbreak@', 'spiritout@', 'herfall'], told: 1, awaited: 1, dulled: 1, hushed: 1 });
  });
  it('one nobody of yours saw: only a far horn, no news and no place', () => {
    expect(run({ by: 2, seen: false })).toEqual({ played: ['farhorn'], told: 0, awaited: 0, dulled: 0, hushed: 0 });
    expect(run({ by: 2, seen: true }, 0)).toMatchObject({ played: ['staffbreak@', 'spiritout@'], hushed: 0 });
  });
  it('the edges darken and clear again', () => {
    expect(darkness(0)).toBe(0);
    expect(darkness(1)).toBe(1);
    expect(darkness(DARK_S)).toBe(0);
    for (const n of THROUGH) expect(EFFECT_NAMES).toContain(n);
  });
});

describe('step 258: the light, and what is left', () => {
  it('begins as her staff breaks and is gone in good time', () => {
    expect(pillar(BREAK_S - 0.01).k).toBe(0);
    expect(pillar(BREAK_S + 0.4)).toMatchObject({ k: 1, foot: 0 });
    expect(pillar(GONE_S).k).toBe(0);
    expect(wave(BREAK_S).k).toBe(0);
    expect(wave(BREAK_S + WAVE_S).k).toBeCloseTo(0);
    for (let t = BREAK_S, r = 0; t < BREAK_S + WAVE_S - 0.05; t += 0.05) { const w = wave(t); expect(w.r).toBeGreaterThanOrEqual(r); r = w.r; }
    expect(descent(1)).toEqual({ down: 1, k: 1 });
    expect(descent(UP_S).k).toBe(0);
  });
  it('the dead lie in full for some seconds, their colour gone, and are away before the rules clear them', () => {
    expect(remains(0)).toEqual({ drain: 0, sink: 0, fade: 1 });
    expect(remains(3)).toEqual({ drain: 1, sink: 0, fade: 1 });
    expect(remains(9).fade).toBe(0);
    expect(remains(9, true).fade).toBe(1);
    expect(remains(COMBAT.bodyTicks / 10 - 1, true).fade).toBe(0);
    for (const tint of [0.92, 1, 1.06]) for (const d of [0, 0.5, 1]) {
      const x = Math.fround(packDrain(tint, d));
      expect(x % 2).toBeCloseTo(tint, 5);
      expect(Math.floor(x / 2) / 30).toBeCloseTo(d, 5);
    }
  });
});

describe('step 258: thrown the way the blow came from', () => {
  const q = new THREE.Quaternion(), feet = new THREE.Vector3(0, R, 0);
  it('from every side, and down flat', () => {
    for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7]]) for (let seed = 1; seed <= 4; seed++) {
      let s = seed;
      const rnd = (): number => ((s = (s * 48271) % 2147483647) / 2147483647) * 2 - 1;
      const from = new THREE.Vector3(-x * 2, R, -z * 2).normalize(), blow = drivenBy(from, new THREE.Vector3(0, 1, 0), 1.1)!;
      const f: Fall = startFall(assets, 'man', { why: 'dies', pose: poseOf(assets, 'man', null), q, feet, scale: 1, land: feet.clone().normalize(), flyS: 0, wind: false, front: false, blow, speed: 0, high: 0, rnd });
      const at = assets.sexes.man.rig.at;
      let down = 0;
      for (let k = 0; k < 180; k++) {
        stepFall(f, 1 / 60, DEAD, 15, 0, feet, 1, () => 0, true);
        const p = drawFall(f, assets, 'man', q, feet, 1);
        if (!down && p[at.neck_01 * 8 + 5] < 0.6) down = k / 60;
      }
      const p = drawFall(f, assets, 'man', q, feet, 1), nx = p[at.neck_01 * 8 + 4], nz = p[at.neck_01 * 8 + 6];
      expect(p[at.neck_01 * 8 + 5], `${x},${z} seed ${seed}`).toBeLessThan(0.45);
      expect(down).toBeLessThan(0.9);
      expect((nx * x + nz * z) / Math.hypot(x, z), `${x},${z} seed ${seed}`).toBeGreaterThan(0.3);
    }
    expect(drivenBy(undefined, new THREE.Vector3(0, 1, 0), 1)).toBeNull();
  });
});
