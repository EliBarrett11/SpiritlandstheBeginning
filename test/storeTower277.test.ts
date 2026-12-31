/**
 * Step 277 (Elliott): a Storehouse's own tower is chosen apart from the Storehouse and works as a Watch Tower: it calls
 * someone up or they are sent, and they stand, see and throw from its platform.
 */
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { pickBuilding, towerBox, type PickItem } from '../src/input/buildingPick';
import { allowed } from '../src/net/orders';
import { hutFrame, lodgeScale } from '../src/render/hutFrame';
import { TW } from '../src/render/lodgeKit';
import { STOREHOUSE, DESTROYED, PROGRESS_FULL, STORE_TOWER, type Building } from '../src/sim/buildings';
import { ALIVE, CALLER, KIN, ROLE_EMBER, ROLE_SHIELD, unitsFromCm, type Ball, type Unit } from '../src/sim/units';
import { FISHING } from '../src/sim/web';
import { World } from '../src/sim/world';
import { pointIndex } from '../src/sim/cube';
import { buildingMark, storeTowerMark } from '../src/ui/markInfo';

const R = 200, run = (w: World, n: number): void => { for (let t = 0; t < n; t++) w.step(); };
const until = (w: World, ok: () => boolean, most = 1500): boolean => { for (let k = 0; k < most && !ok(); k++) w.step(); return ok(); };
function match(seed = 1): { w: World; b: Building; her: Unit } {
  const w = new World(seed);
  for (const v of [0, 1]) {
    w.issue({ kind: 'setupVillage', village: v, huts: 0, kin: 12, wood: 40, store: 0 });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  w.issue({ kind: 'startMatch', villages: [0, 1], food: 1 });
  run(w, 5);
  const kin = w.units.list.filter((u) => u.village === 0 && u.type === KIN && u.state === ALIVE);
  w.issue({ kind: 'train', ids: kin.slice(0, 2).map((u) => u.id), role: ROLE_SHIELD });
  w.issue({ kind: 'train', ids: kin.slice(2, 4).map((u) => u.id), role: ROLE_EMBER });
  run(w, 5);
  const b = w.buildings.list.find((x) => x.type === STOREHOUSE && x.state !== DESTROYED && w.units.villageOfSite(x) === 0)!;
  return { w, b, her: w.units.list.find((u) => u.type === CALLER && u.village === 0)! };
}
const up = (w: World, b: Building): Unit | undefined => w.units.towerFolk(b.id).find((u) => u.onTower);
const metres = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / unitsFromCm(100);

describe('Step 277: the tower of a Storehouse', () => {
  it('calls someone up beside it, another takes over, and Come down empties it', () => {
    const { w, b, her } = match(), U = w.units;
    w.issue({ kind: 'towerCall', tower: b.id, role: ROLE_SHIELD });
    expect(until(w, () => !!up(w, b))).toBe(true);
    const first = up(w, b)!;
    expect(first.role).toBe(ROLE_SHIELD);
    // Not at the Storehouse's door across the court: at the foot of the tower itself.
    expect(metres(first.p, U.platform(b).c)).toBeLessThan(6);
    expect(metres(first.p, U.platform(b).c)).toBeLessThan(metres(U.info(b).door, U.platform(b).c));
    w.issue({ kind: 'postTower', ids: [her.id], tower: b.id });
    expect(until(w, () => her.onTower)).toBe(true);
    expect(first.onTower).toBe(false);
    w.issue({ kind: 'towerOut', tower: b.id });
    run(w, 5);
    expect(U.towerFolk(b.id)).toEqual([]);
  });

  it('whoever is up sees as from a Watch Tower, and nobody stays on one that has fallen', () => {
    const { w, b } = match();
    // Those who see from the Storehouse's middle: itself, and whoever is up.
    const at = w.units.graph.idOf[b.face][pointIndex(b.i, b.j)], here = (): number[] => w.eyes().filter((e) => e.point === at).map((e) => e.sightM);
    expect(here().length).toBe(1);
    w.issue({ kind: 'towerCall', tower: b.id, role: ROLE_SHIELD });
    expect(until(w, () => !!up(w, b))).toBe(true);
    const u = up(w, b)!;
    expect(here().length).toBe(2);
    expect(Math.max(...here())).toBeGreaterThan(Math.min(...here()));
    b.state = DESTROYED;
    run(w, 2);
    expect(u.onTower).toBe(false);
  });

  it('they stand where the tower is drawn, and fire leaves from there', () => {
    const { w, b } = match(), U = w.units, fish = U.food.grove(U.food.sourceOf(b.id))!.kind === FISHING, T = fish ? STORE_TOWER.fish : STORE_TOWER.court;
    const { dir, fwd } = hutFrame(b), y = new THREE.Vector3(...dir).normalize(), z = new THREE.Vector3(...fwd), x = y.clone().cross(z), k = lodgeScale(b, R)[0];
    const drawn = y.clone().multiplyScalar(R).addScaledVector(x, (T.x / 100) * k).addScaledVector(z, (T.z / 100) * k).normalize();
    const top = U.platform(b);
    expect(new THREE.Vector3(...top.c).normalize().distanceTo(drawn) * R).toBeLessThan(0.25);
    expect(top.deckCm / 100).toBeCloseTo((TW.deck * T.pct) / 100, 1);
    const ember = U.list.find((u) => u.role === ROLE_EMBER && u.village === 0)!, foe = U.list.find((u) => u.village === 1)!;
    ember.tower = b.id;
    ember.onTower = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const all = U as any;
    all.balls.length = 0;
    all.throwFire(ember, foe, foe.p);
    for (const q of all.balls as Ball[]) expect([q.fromFloor, q.fromTop]).toEqual([b.levelCm + top.deckCm, top.c]);
    expect(all.balls.length).toBe(2);
  });

  it('the Storehouse keeps its own mark with a way to the tower; the tower has the rings of a Watch Tower', () => {
    const { w, b } = match();
    expect(buildingMark(w, b, '#a00').actions!.map((a) => a.id)).toEqual(['lookout']);
    const M = storeTowerMark(w, b);
    expect(M.title).toBe('Storehouse tower');
    expect(M.actions!.map((a) => a.id)).toEqual(['tower1', 'tower2', 'tower3', 'tower4', 'tower0']);
    expect(allowed(w, 0, { kind: 'towerCall', tower: b.id, role: 1 })).not.toBeNull();
    expect(allowed(w, 1, { kind: 'towerCall', tower: b.id, role: 1 })).toBeNull();
  });

  it('a click on the tower finds the tower, one on the court or the hall the Storehouse; a building site has none yet', () => {
    for (const fish of [false, true]) {
      const box = towerBox(fish, 1), it0: PickItem = { id: 7, type: STOREHOUSE, up: [0, 1, 0], fwd: [0, 0, 1], base: 0, progress: PROGRESS_FULL, tower: box };
      // From in front and above, as the camera looks; x across is up x fwd.
      const at = (x: number, y: number, z: number, item = it0) => {
        const d = new THREE.Vector3(0, -0.8, -0.6), o = new THREE.Vector3(x, R + y, z).addScaledVector(d, -40);
        return pickBuilding(o.toArray(), d.toArray(), [item], R);
      };
      expect(at(box.cx, 6.3, box.cz)).toMatchObject({ id: 7, tower: true });
      expect(at(-4.5, 3, 3)).toMatchObject({ id: 7, tower: false });
      expect(at(0, 0.5, 1)).toMatchObject({ id: 7, tower: false });
      expect(at(box.cx, 3, box.cz, { ...it0, progress: 500 })?.tower ?? false).toBe(false);
    }
  });

  it('on many planets the way up is beside the tower, for every Storehouse of a start', () => {
    let near = 0, all = 0;
    for (const seed of [2, 3, 4, 5]) {
      const { w } = match(seed);
      for (const b of w.buildings.list.filter((x) => x.type === STOREHOUSE)) {
        all++;
        if (metres(w.units.towerFoot(b), w.units.platform(b).c) < 7) near++;
      }
    }
    expect(all).toBeGreaterThan(4);
    expect(near).toBe(all);
  });
});
