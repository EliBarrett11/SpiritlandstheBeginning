// Step 219: under the fog the player sees what their tribe last saw (src/render/lastSeen.ts), and of land never seen its shape only.
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import { LastSeen } from '../src/render/lastSeen';
import { pointIndex } from '../src/sim/cube';
import { DESTROYED, HUT } from '../src/sim/buildings';
import { T_FALLEN, T_FULL } from '../src/sim/wood';
import { hutTargets } from '../src/render/hutGame';
import { groundColour, unknownColour } from '../src/ui/minimapMath';

type V = [number, number, number];
const run = (w: World, n: number): void => { for (let k = 0; k < n; k++) w.step(); };
/** Village 0 (the player's) and village 1, each with its Huts and Kin; the player has nobody near village 1. */
function match(): { w: World; seen: LastSeen; there: V; scout: number; home: V } {
  const w = new World(1);
  const seen = new LastSeen(w, 0);
  w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 6, wood: 20 });
  w.issue({ kind: 'setupVillage', village: 1, huts: 3, kin: 3, wood: 20 });
  run(w, 10);
  const there = [...w.units.villagePos(1)] as V;
  const u = w.units.list.find((x) => x.village === 0)!;
  return { w, seen, there, scout: u.id, home: [...u.p] as V };
}
const go = (w: World, id: number, to: V): void => {
  w.issue({ kind: 'warp', ids: [id], target: to });
  run(w, 6);
};
const theirs = (s: LastSeen) => s.world.buildings.list.filter((b) => s.world.units.villageOfSite(b) === 1);

describe('Step 219: never seen', () => {
  it('nothing of a village nobody has found is there: buildings, torches, goods, levelled ground, trees', () => {
    const { w, seen } = match();
    expect(w.buildings.list.some((b) => w.units.villageOfSite(b) === 1)).toBe(true);
    expect(theirs(seen)).toHaveLength(0);
    expect(seen.torches.list.every((t) => t.tribe === 0)).toBe(true);
    // Its plots are level in the rules, but not as the player knows the land.
    const b = w.buildings.list.find((x) => w.units.villageOfSite(x) === 1 && x.type === HUT)!;
    const at = pointIndex(b.i, b.j);
    expect(w.buildings.plotPoints[b.face][at]).toBe(1);
    expect(seen.world.buildings.plotPoints[b.face][at]).toBe(0);
    expect(seen.world.buildings.edits.length).toBeLessThan(w.buildings.edits.length);
    // The player's own are all there, and levelled.
    const own = w.buildings.list.filter((x) => w.units.villageOfSite(x) === 0);
    for (const o of own) expect(seen.world.buildings.byId(o.id)).toBe(o);
    const h = own.find((x) => x.type === HUT)!;
    expect(seen.terrain.heights[h.face][pointIndex(h.i, h.j)]).toBe(w.terrain.heights[h.face][pointIndex(h.i, h.j)]);
    // Trees: those on explored ground only.
    for (let t = 0; t < w.woods.wildFrom; t++) expect(!!seen.unknownTree[t]).toBe(!w.vision.knows(0, w.woods.point[t]));
  });

  it('the map shows its shape in one plain tone: land from sea, slopes, but not its height or terrain', () => {
    expect(unknownColour(3, 1)).toBe(unknownColour(40, 1));
    expect(groundColour(3, 1)).not.toBe(groundColour(40, 1));
    expect(unknownColour(3, 1)).not.toBe(unknownColour(-3, 1));
    expect(unknownColour(-3, 1)).toBe(unknownColour(-30, 1));
    expect(unknownColour(3, 1.2)).not.toBe(unknownColour(3, 0.8));
  });
});

describe('Step 219: seen before', () => {
  it('buildings stay as they were last seen, and are gone only once their place is seen again', () => {
    const { w, seen, scout, home } = match();
    const live = w.buildings.list.find((x) => x.type === HUT && w.units.villageOfSite(x) === 1)!, at = [...w.units.info(live).c] as V;
    go(w, scout, at);
    expect(theirs(seen).length).toBeGreaterThan(0);
    const b = seen.world.buildings.byId(live.id)!;
    expect(b).toBe(live);
    expect(seen.terrain.heights[b.face][pointIndex(b.i, b.j)]).toBe(w.terrain.heights[b.face][pointIndex(b.i, b.j)]);
    go(w, scout, home);
    const last = { progress: live.progress, health: live.health, state: live.state };
    expect(seen.isNow(b.id)).toBe(false);
    // Out of sight it burns down and is taken away: nothing of it shows.
    w.issue({ kind: 'damage', id: b.id });
    w.issue({ kind: 'burn', id: b.id });
    run(w, 6);
    expect(live.health).toBeLessThan(last.health);
    const kept = seen.world.buildings.byId(b.id)!;
    expect(kept).toMatchObject(last);
    expect(kept.fire).toBe(0);
    const drawn = hutTargets(seen.world, [[1, 0, 0]], 0, undefined, undefined, (id) => seen.isNow(id)).find((t) => t.key === b.id)!;
    expect(drawn).toMatchObject({ fire: 0, damage: 0, use: 0, pulse: 0 });
    w.issue({ kind: 'remove', id: b.id });
    run(w, 6);
    expect(w.buildings.byId(b.id)).toBeUndefined();
    expect(seen.world.buildings.byId(b.id)).toBeDefined();
    const layout = seen.world.buildings.layoutVersion;
    go(w, scout, at);
    expect(seen.world.buildings.byId(b.id)).toBeUndefined();
    expect(seen.world.buildings.layoutVersion).toBeGreaterThan(layout);
  });

  it('a building put up out of sight is found only when somebody looks', () => {
    const { w, seen, there, scout, home } = match();
    go(w, scout, there);
    go(w, scout, home);
    const v = w.terrain.villages[1];
    let put = -1;
    for (let r = 4; r < 12 && put < 0; r++)
      for (let f = 0; f < 8 && put < 0; f += 2)
        for (const [di, dj] of [[r, 0], [0, r], [-r, 0], [0, -r], [r, r], [-r, -r]])
          if (put < 0 && w.buildings.check(v.face, v.i + di, v.j + dj, f, false, HUT).result === 'ok') {
            w.issue({ kind: 'place', face: v.face, i: v.i + di, j: v.j + dj, facing: f, progress: 1000, type: HUT });
            run(w, 6);
            put = w.buildings.list[w.buildings.list.length - 1].id;
          }
    expect(put).toBeGreaterThanOrEqual(0);
    expect(seen.world.buildings.byId(put)).toBeUndefined();
    go(w, scout, [...w.units.info(w.buildings.byId(put)!).c] as V);
    expect(seen.world.buildings.byId(put)?.state).not.toBe(DESTROYED);
    expect(seen.world.buildings.byId(put)).toBeDefined();
  });

  it('a tree felled out of sight stands until its place is seen', () => {
    const { w, seen, there, scout, home } = match();
    // The nearest whole tree to their village.
    const far = (k: number): number => Math.hypot(...w.woods.pos(k).map((x, a) => x - there[a]));
    let wood = -1;
    for (let k = 0; k < w.woods.wildFrom; k++) if (w.woods.state[k] === T_FULL && w.woods.logs[k] > 1 && (wood < 0 || far(k) < far(wood))) wood = k;
    const spot = w.woods.pos(wood) as V;
    go(w, scout, spot);
    const near = (t: number): boolean => w.vision.sees(0, w.woods.point[t]) && w.woods.state[t] === T_FULL && w.woods.logs[t] > 1;
    // (The furthest from home: a Storehouse's lookout sees far.)
    const away = (k: number): number => Math.hypot(...w.woods.pos(k).map((x, a) => x - home[a]));
    const t = Array.from({ length: w.woods.wildFrom }, (_, k) => k).filter(near).sort((a, b) => away(b) - away(a))[0];
    expect(t).toBeDefined();
    go(w, scout, home);
    expect(w.vision.sees(0, w.woods.point[t])).toBe(false);
    w.woods.cut(t, [there[0], there[1], there[2]], w.tick);
    run(w, 6);
    expect(w.woods.state[t]).toBe(T_FALLEN);
    expect(seen.world.woods.state[t]).toBe(T_FULL);
    expect(seen.world.woods.active).not.toContain(t);
    expect(seen.world.woods.hasWork(t)).toBe(true);
    go(w, scout, spot);
    expect(seen.world.woods.state[t]).toBe(T_FALLEN);
    expect(seen.world.woods.active).toContain(t);
  });

  it('ground a spell moved out of sight keeps its old shape until it is seen, and the coast is then baked again', () => {
    const { w, seen, there, scout } = match();
    const v = w.terrain.villages[1], k = pointIndex(v.i, v.j), before = seen.terrain.heights[v.face][k];
    w.terrain.setHeight({ face: v.face, i: v.i, j: v.j }, before + 300);
    w.units.spells.edits.push({ face: v.face, i0: v.i - 1, j0: v.j - 1, i1: v.i + 1, j1: v.j + 1 });
    run(w, 6);
    expect(w.units.spells.edits).toHaveLength(0);
    expect(seen.terrain.heightAt(v.face, v.i, v.j)).toBe(before);
    expect(seen.spellEdits).toHaveLength(0);
    // (The rules easing the land as the match begins must not let it through either.)
    seen.takeGround();
    expect(seen.terrain.heightAt(v.face, v.i, v.j)).toBe(before);
    go(w, scout, there);
    expect(seen.terrain.heightAt(v.face, v.i, v.j)).toBe(w.terrain.heightAt(v.face, v.i, v.j));
    expect(seen.spellEdits.length).toBeGreaterThan(0);
    expect(seen.lateSea.length).toBeGreaterThan(0);
  });

  it('the match itself plays the same with and without it', () => {
    const play = (fog: boolean): number => {
      const w = new World(3);
      if (fog) new LastSeen(w, 0);
      w.issue({ kind: 'startMatch', villages: [0, 1], popCap: 100, wild: 1, weather: 1, food: 1, night: 1 });
      w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 12, wood: 5 });
      w.issue({ kind: 'setupVillage', village: 1, huts: 3, kin: 12, wood: 5 });
      run(w, 300);
      return w.checksum();
    };
    expect(play(true)).toBe(play(false));
  });

  it('is quick', () => {
    const { w, seen } = match();
    let worst = 0, sum = 0;
    for (let k = 0; k < 200; k++) {
      w.step();
      sum += seen.ms;
      if (k > 20) worst = Math.max(worst, seen.ms);
    }
    console.info(`last seen: ${(sum / 200).toFixed(3)} ms a step, worst ${worst.toFixed(2)}`);
    expect(sum / 200).toBeLessThan(1);
  });
});
