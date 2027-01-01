/** Step 157: night in the rules: where it is dark, who sees how far, torches, lanterns, and the rivals' night raids. */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim';
import { NIGHT, nightSight, turnSin } from '../src/sim/night';
import { VISION } from '../src/sim/vision';
import { SPHERE_UNITS } from '../src/sim/cube';
import { ALIVE, isWarrior, ROLE_KIN, ROLE_SHADE, ROLE_SHIELD } from '../src/sim/units';
import { frameSun, matchHour, matchSkyFrame } from '../src/render/timeOfDay';
import { runDuel } from '../src/ai/duel';

const unit = (p: readonly number[]): number[] => { const l = Math.hypot(p[0], p[1], p[2]); return p.map((x) => x / l); };
const steps = (w: World, n: number): void => { for (let k = 0; k < n; k++) w.step(); };
/** The first tick it is fully dark at village v (and stays so for a while). */
const darkTick = (w: World, v: number): number => {
  const at = w.units.villagePos(v);
  for (let t = 0; t < NIGHT.dayTicks; t += 10) if (w.night.darkAt(at, t) === 100 && w.night.darkAt(at, t + 600) === 100) return t;
  throw new Error('no night');
};
/** A match standing in the dark at village 0 (the clock is moved on, nothing else has happened). */
function nightWorld(night = 1): World {
  const w = new World(3);
  for (const v of [0, 1]) w.issue({ kind: 'setupVillage', village: v, huts: 3, kin: 12, wood: 5 });
  w.issue({ kind: 'startMatch', villages: [0, 1], night });
  steps(w, 5);
  w.tick = darkTick(w, 0);
  steps(w, 10);
  return w;
}

describe('step 157: the night', () => {
  it('the integer sine is close to the real one', () => {
    for (let t = 0; t < 6000; t += 37) expect(turnSin(t, 6000) / (1 << 14)).toBeCloseTo(Math.sin((t / 6000) * 2 * Math.PI), 2);
  });

  it('is dark in the rules where it looks dark', () => {
    for (const seed of [1, 4]) {
      const w = new World(seed), vs = [0, 1, 2, 3].map((v) => unit(w.units.villagePos(v)));
      const F = matchSkyFrame(vs, w.night.axis);
      for (let t = 0; t < 6000; t += 250) {
        const sun = frameSun(F, matchHour(t)), mine = w.night.sun(t);
        for (let k = 0; k < 3; k++) expect(Math.abs(mine[k] / SPHERE_UNITS - sun[k])).toBeLessThan(0.01);
      }
      // Every village has a long night and a long day.
      for (const v of vs) {
        const p = v.map((x) => Math.round(x * SPHERE_UNITS));
        let dark = 0, light = 0;
        for (let t = 0; t < 6000; t += 50) { const d = w.night.darkAt(p, t); if (d === 100) dark++; if (d === 0) light++; }
        expect(dark).toBeGreaterThan(35);
        expect(light).toBeGreaterThan(45);
      }
    }
  });

  it('shortens sight for everyone but Shades, fading with the light', () => {
    expect(nightSight(VISION.warriorM, NIGHT.sightPct, 0)).toBe(22);
    expect(nightSight(VISION.warriorM, NIGHT.sightPct, 100)).toBe(13);
    expect(nightSight(VISION.warriorM, NIGHT.sightPct, 50)).toBe(17);
    expect(nightSight(VISION.towerM, NIGHT.towerPct, 100)).toBe(38);
    const w = nightWorld();
    const kin = w.units.list.filter((u) => u.village === 0 && u.role === ROLE_KIN && u.state === ALIVE);
    kin[0].role = ROLE_SHIELD;
    kin[1].role = ROLE_SHADE;
    const eyes = w.eyes(), of = (p: readonly number[]): number => eyes.find((e) => e.p === p)!.sightM;
    expect(of(kin[0].p)).toBe(13);
    expect(of(kin[1].p)).toBe(VISION.shadeM);
    expect(of(kin[2].p)).toBe(10);
    // Without night in the match nothing changes.
    const d = nightWorld(0), k = d.units.list.find((u) => u.village === 0 && u.role === ROLE_KIN && u.state === ALIVE)!;
    expect(d.eyes().find((e) => e.p === k.p)!.sightM).toBe(VISION.kinM);
    expect(d.glows()).toEqual([]);
  });

  it('a torch shows its tribe the ground round it until it is put out', () => {
    const w = nightWorld();
    const posts = w.torches.list.filter((t) => t.tribe === 0);
    expect(posts.length).toBeGreaterThan(0);
    // Only the buildings and torches look (the people's own eyes left out).
    const look = (): number => {
      const still = w.eyes().filter((e) => e.tribe === 0 && !w.units.list.some((u) => u.p === e.p));
      w.vision.redo(0, still);
      return w.vision.visible[0].reduce((n, x) => n + x, 0);
    };
    const lit = look();
    for (const t of posts) t.lit = 0;
    const out = look();
    // (A Storehouse's lookout sees much of it by itself, since the Food web.)
    expect(out).toBeLessThan(lit * 0.98);
  });

  it('a lantern is seen from far off in the dark; a warrior is not', () => {
    const w = nightWorld();
    const kin = w.units.list.filter((u) => u.role === ROLE_KIN && u.state === ALIVE);
    const mine = kin.find((u) => u.village === 1)!, theirs = kin.find((u) => u.village === 0)!;
    // A point 20 to 26 m from the watcher.
    const g = w.units.graph, m = SPHERE_UNITS / 200;
    let point = -1;
    for (let p = 0; p < g.count && point < 0; p++) {
      const d = Math.hypot(g.pos[p * 3] - theirs.p[0], g.pos[p * 3 + 1] - theirs.p[1], g.pos[p * 3 + 2] - theirs.p[2]) / m;
      if (d > 20 && d < 26) point = p;
    }
    mine.point = point;
    (mine as { p: number[] }).p = [g.pos[point * 3], g.pos[point * 3 + 1], g.pos[point * 3 + 2]];
    const eyes = w.eyes().filter((e) => e.p === theirs.p);
    expect(eyes.length).toBe(1);
    w.vision.redo(0, eyes, w.glows());
    expect(w.vision.sees(0, point)).toBe(true);
    mine.role = ROLE_SHIELD;
    expect(isWarrior(mine)).toBe(true);
    w.vision.redo(0, eyes, w.glows().filter((l) => l.p !== mine.p && l.tribe === 0));
    expect(w.vision.sees(0, point)).toBe(false);
    expect(w.glows().some((l) => l.p === mine.p)).toBe(false);
  });

  it('a rival times its first wave to reach its foe in the dark, and the same match plays the same twice', () => {
    // (Hard on map 1 was out at the other village in its 19th minute. Step 205: on map 2 the armies now meet on the way; step 207: on map 3 none comes within the 20 minutes any more; step 208: map 2 again, in the 16th minute; step 232: map 3, in the 19th; step 254: map 10, in the 15th.)
    const play = (every?: (w: World) => void): number => runDuel(10, 12000, [4, 2], [0, 1], every, 0, 0, 1).checksum;
    const dark: number[] = [];
    const one = play((w) => {
      const at = w.units.villagePos(1), near = (SPHERE_UNITS / 200) * 50;
      const n = w.units.list.filter((u) => u.village === 0 && u.state === ALIVE && isWarrior(u) && Math.hypot(u.p[0] - at[0], u.p[1] - at[1], u.p[2] - at[2]) < near).length;
      if (n >= 3) dark.push(w.night.at(at, w.tick));
    });
    expect(dark.length).toBeGreaterThan(0);
    expect(dark[0]).toBeGreaterThanOrEqual(NIGHT.darkPct);
    expect(play()).toBe(one);
  }, 120000);
});
