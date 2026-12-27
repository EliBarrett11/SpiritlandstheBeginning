/** Step 188: what the panel of a Dock or Balloon Hut says while its vehicles are made. */
import { describe, expect, it } from 'vitest';
import { BALLOON_HUT } from '../src/sim/buildings';
import { VESSEL } from '../src/sim/vessels';
import { readyVessels, yardInfo } from '../src/ui/yardInfo';
import { finishedLodge, matchWorld } from './train10b.helpers';

describe('Step 188: the panel of a Dock or Balloon Hut', () => {
  it('follows a balloon from the call to standing ready', () => {
    const w = matchWorld(1, 16, 10, 2);
    const b = finishedLodge(w, BALLOON_HUT);
    const idle = yardInfo(w, b, '#fff');
    expect(idle).toMatchObject({ boat: false, seats: 2, wood: 3, secs: 35, have: 0, jobs: [], ready: 0, full: '' });
    expect(idle.note).toContain('Press Build');
    w.issue({ kind: 'yardCall', building: b.id, count: 2 });
    const seen = new Set<string>();
    let part = 0;
    for (let k = 0; k < 1500 && readyVessels(w, b).length < 2; k++) {
      w.step();
      const i = yardInfo(w, b, '#fff');
      if (!i.jobs.length) continue;
      seen.add(i.jobs[0].doing.split(' · ')[0]);
      part = Math.max(part, i.jobs[0].part);
      // The logs shown are the logs there, no more than each needs.
      expect(i.jobs.reduce((n, j) => n + j.logs, 0)).toBeLessThanOrEqual(w.units.yardWood.get(b.id) ?? 0);
      expect(i.jobs.every((j) => j.logs <= i.wood)).toBe(true);
    }
    expect([...seen]).toEqual(expect.arrayContaining(['Kin on the way', 'Building']));
    expect(part).toBeGreaterThan(95);
    const done = yardInfo(w, b, '#fff');
    expect(done).toMatchObject({ have: 2, ready: 2, jobs: [], fade: '' });
    expect(done.note).toContain('climb in');
    // Left empty, the panel counts down to the first falling apart.
    while (w.tick < 1200) w.step();
    for (const v of w.units.vessels.list) v.emptySince = w.tick - VESSEL.decayTicks + 725;
    expect(yardInfo(w, b, '#fff').fade).toBe('1:13');
  });

  it('says why no more can be begun', () => {
    const w = matchWorld(1, 16, 0, 2);
    const b = finishedLodge(w, BALLOON_HUT);
    w.issue({ kind: 'yardCall', building: b.id, count: 9 });
    w.step();
    w.step();
    const i = yardInfo(w, b, '#fff');
    expect(i.room).toBe(0);
    expect(i.jobs.length).toBe(VESSEL.yardMost);
    expect(i.full).toContain('are being made here');
  });
});
