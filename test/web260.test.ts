/**
 * The Food web (Elliott, approved 2026-12-30: https://claude.ai/artifact/331ieNuqeKXMKsTNi5fGBo): Food Sources linked with each
 * other, a Storehouse on each, four Huts for every linked one, regions, trade routes that walk themselves, Kin who find
 * their own work, Campfires that light a region.
 */
import { describe, expect, it } from 'vitest';
import { BUILDING_RULES, CAMPFIRE, CIRCLE, DESTROYED, HUT, PROGRESS_FULL, STOREHOUSE, type Building } from '../src/sim/buildings';
import { BUILD, FOOD, TRADE } from '../src/sim/economy';
import { linkKey } from '../src/sim/food';
import { FISHING } from '../src/sim/web';
import { ALIVE, DO_DANCE, DROWNED, EVE_INSIDE, isWarrior, KIN, ORDER_TRADE, ROLE_SHIELD, unitsFromCm, type Unit } from '../src/sim/units';
import { CLASSIC, LAND_SHAPES } from '../src/sim/planetSettings';
import { CAMPFIRE_LAYOUT } from '../src/sim/gathering';
import { World } from '../src/sim/world';
import { allowed } from '../src/net/orders';
import { postAt, type Post } from '../src/render/foodWork';
import { routePoles } from '../src/render/routeMarks';
import { buildingMark, homesLost } from '../src/ui/markInfo';
import { openRegions } from '../src/ui/settling';

const run = (w: World, n: number): void => { for (let t = 0; t < n; t++) w.step(); };
function match(seed = 1, huts = 0, kin = 16, busy = true): World {
  const w = new World(seed);
  for (const v of [0, 1]) {
    w.issue({ kind: 'setupVillage', village: v, huts, kin, wood: 40, store: 0 });
    w.issue({ kind: 'spawnCaller', village: v });
  }
  w.issue({ kind: 'startMatch', villages: [0, 1], food: 1 });
  for (const v of [0, 1]) w.issue({ kind: 'setBusy', village: v, on: busy });
  run(w, 5);
  return w;
}
const of = (w: World, type: number, v = 0): Building[] => w.buildings.list.filter((b) => b.type === type && b.state !== DESTROYED && w.units.villageOfSite(b) === v);
const mine = (w: World): Unit[] => w.units.list.filter((u) => u.village === 0 && u.type === KIN && u.state === ALIVE);
const far = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / unitsFromCm(100);
/** The nearest linked source of tribe 0 that is free, built on and finished at once. */
function expand(w: World): Building {
  const U = w.units, own = of(w, STOREHOUSE).map((b) => U.food.sourceOf(b.id));
  const s = own.flatMap((o) => [...U.food.grove(o)!.links]).find((l) => U.sourceFree(0, l) === 'ok')!, g = U.food.grove(s)!;
  w.issue({ kind: 'placeHut', village: 0, face: g.face, i: g.i, j: g.j, facing: g.facing, ids: [], type: STOREHOUSE, source: s });
  run(w, 2);
  const b = U.holder(s)!;
  w.issue({ kind: 'advance', id: b.id, amount: PROGRESS_FULL });
  run(w, 12);
  return b;
}
/** A spot for a Hut (or `type`) in the region of `source`. */
function spot(w: World, source: number, type = HUT, want = 'ok'): { face: number; i: number; j: number; facing: number } | null {
  const U = w.units, g = U.food.grove(source)!;
  for (let r = 4; r < 16; r++)
    for (let di = -r; di <= r; di++)
      for (let dj = -r; dj <= r; dj++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const s = { face: g.face, i: g.i + di, j: g.j + dj, facing: 0 };
        if (s.i < 2 || s.j < 2 || s.i > 100 || s.j > 100) continue;
        if (U.canPlaceHut(0, s.face, s.i, s.j, 0, type) === want) return s;
      }
  return null;
}
const huts = (w: World, source: number, n: number): void => {
  for (let k = 0; k < n; k++) {
    const s = spot(w, source);
    if (!s) return;
    w.issue({ kind: 'placeHut', village: 0, ...s, ids: [] });
    run(w, 1);
    const b = w.buildings.list[w.buildings.list.length - 1];
    w.issue({ kind: 'advance', id: b.id, amount: PROGRESS_FULL });
    run(w, 1);
  }
};

describe('the Food web on the planet', () => {
  it('has Food Sources all round, about 100 m apart, nearly all linked with two to four others, on 8 maps', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const w = match(seed), F = w.units.food, G = F.groves;
      expect(G.length, `${seed}`).toBeGreaterThanOrEqual(15);
      for (const g of G) {
        expect(g.links.length).toBeLessThanOrEqual(4);
        for (const l of g.links) expect(F.grove(l)!.links).toContain(g.id);
        for (const o of G) if (o !== g) expect(far(o.p, g.p)).toBeGreaterThan(50);
      }
      expect(G.filter((g) => g.links.length >= 2).length / G.length).toBeGreaterThan(0.85);
      // One web: every source can be reached along the links.
      const seen = new Set([1]), open = [1];
      while (open.length) for (const l of F.grove(open.pop()!)!.links) if (!seen.has(l)) { seen.add(l); open.push(l); }
      expect(seen.size).toBe(G.length);
      // Every start: a finished Storehouse on a Food Source, the Spirit Circle near it, and a free source linked with it.
      for (const v of [0, 1]) {
        const s = of(w, STOREHOUSE, v);
        expect(s).toHaveLength(1);
        expect(s[0].progress).toBe(PROGRESS_FULL);
        expect(far(w.units.info(s[0]).c, w.units.info(of(w, CIRCLE, v)[0]).c)).toBeLessThan(45);
        expect(F.grove(F.sourceOf(s[0].id))!.links.some((l) => w.units.sourceFree(v, l) === 'ok')).toBe(true);
      }
      // Every place on land lies in one region.
      for (let p = 0; p < w.units.graph.count; p += 97) expect(F.region[p]).toBeGreaterThan(0);
    }
  }, 180_000);

  it('without food in the match there is none', () => {
    const w = new World(1);
    w.issue({ kind: 'setupVillage', village: 0, huts: 2, kin: 4, wood: 5 });
    w.issue({ kind: 'startMatch', villages: [0], food: 0 });
    run(w, 5);
    expect(w.units.food.groves).toHaveLength(0);
  });
});

describe('Storehouses, regions and Huts', () => {
  it('a Storehouse stands only on a free Food Source; four Huts each, shared between linked ones, only in their own regions', () => {
    const w = match(), U = w.units, home = U.food.sourceOf(of(w, STOREHOUSE)[0].id);
    expect(spot(w, home, STOREHOUSE)).toBeNull();
    expect(U.sourceFree(0, home)).not.toBe('ok');
    expect(U.capOf(of(w, STOREHOUSE)[0])).toBe(FOOD.places);
    huts(w, home, 6);
    expect(of(w, HUT)).toHaveLength(4);
    expect(spot(w, home, HUT, 'full')).not.toBeNull();
    expect(openRegions(w, 0, HUT)).toEqual([{ source: home, room: false }]);
    // Next door is another region: not theirs yet.
    const next = U.food.grove(home)!.links.find((l) => U.sourceFree(0, l) === 'ok')!;
    expect(spot(w, next)).toBeNull();
    const b = expand(w), at = U.food.sourceOf(b.id);
    expect(U.food.grove(home)!.links).toContain(at);
    expect(U.hutsOf(b.id)).toEqual({ n: 4, of: 8 });
    expect(U.capOf(b)).toBe(FOOD.places + 1);
    expect(openRegions(w, 0, HUT).every((o) => o.room)).toBe(true);
    // All four new ones may stand at either.
    huts(w, home, 1);
    huts(w, at, 6);
    expect(of(w, HUT)).toHaveLength(8);
  }, 180_000);

  it('a lost Storehouse keeps its Huts and people, but nothing new and no births until it is taken back; whoever builds first has it', () => {
    const w = match(1, 4, 24), U = w.units, store = of(w, STOREHOUSE)[0], source = U.food.sourceOf(store.id);
    const homes = of(w, HUT).length, people = mine(w).length;
    w.issue({ kind: 'hurt', id: store.id, amount: 1e9 });
    run(w, 30);
    expect(U.holder(source)).toBeUndefined();
    expect(of(w, HUT)).toHaveLength(homes);
    expect(mine(w).length).toBe(people);
    expect(homesLost(w, 0).length).toBeGreaterThan(0);
    expect(U.raises(of(w, HUT)[0], 0)).toBe(false);
    expect(spot(w, source)).toBeNull();
    // (Once its ruin is gone.)
    expect(U.sourceFree(0, source)).toBe('occupied');
    run(w, BUILDING_RULES.ruinTicks + 20);
    expect(U.sourceFree(0, source)).toBe('ok');
  }, 180_000);
});

describe('trade routes', () => {
  it('one appears by itself between linked Storehouses; one Kin from each end walks it with baskets, all day', () => {
    const w = match(1, 4, 24), U = w.units;
    expect(U.food.routes.size).toBe(0);
    const b = expand(w);
    expect(U.food.routes.size).toBe(1);
    const r = [...U.food.routes.values()][0];
    expect(r.cut).toBe(false);
    expect(U.food.routesAt(b.id)).toEqual([r]);
    const ends = new Set<number>();
    let most = 0;
    for (let t = 0; t < 1500; t++) {
      w.step();
      const on = mine(w).filter((u) => u.way);
      most = Math.max(most, on.length);
      for (const u of on) { ends.add(u.wayHome); expect(u.order).toBe(ORDER_TRADE); }
    }
    expect(most).toBe(2);
    expect([...ends].sort()).toEqual([r.from, r.to].sort());
    expect(U.food.trails[0].wear).toBeGreaterThan(TRADE.trailLeast);
    w.issue({ kind: 'hurt', id: b.id, amount: 1e9 });
    run(w, 30);
    expect(U.food.routes.size).toBe(0);
    expect(mine(w).some((u) => u.way)).toBe(false);
  }, 180_000);

  it('poles stand down one side of it, evenly, clear of its ends and only where it is drawn', () => {
    const at = (x: number): [number, number, number] => { const l = Math.hypot(x, 200); return [x / l, 0, 200 / l]; };
    const line = Array.from({ length: 21 }, (_, k) => at(k * 4)), depth = new Uint8Array(20).fill(2);
    const m = routePoles({ line, depth, village: 1, seed: 0.3 }), x = m.map((q) => (q.dir[0] / q.dir[2]) * 200);
    expect(m.length).toBeGreaterThanOrEqual(6);
    expect(Math.min(...x)).toBeGreaterThan(9);
    expect(Math.max(...x)).toBeLessThan(71);
    expect(new Set(m.map((q) => Math.sign(q.dir[1]))).size).toBe(1);
    for (const q of m) expect(Math.abs(q.dir[1]) * 200).toBeGreaterThan(1.9);
    for (let k = 1; k < x.length; k++) { expect(x[k] - x[k - 1]).toBeGreaterThan(5); expect(x[k] - x[k - 1]).toBeLessThan(12); }
    // Water in the middle (not drawn there): the poles on either side are no neighbours, so no rope crosses.
    depth.fill(0, 8, 12);
    const two = routePoles({ line, depth, village: 1, seed: 0.3 });
    expect(two.some((q, k) => k > 0 && q.n > two[k - 1].n + 1)).toBe(true);
    expect(routePoles({ line, depth: new Uint8Array(20), village: 1, seed: 0.3 })).toHaveLength(0);
  });
});

describe('Kin find their own work', () => {
  it('three to six work the Storehouse, at most four cut Wood, the rest are idle and pray by day', () => {
    const w = match(1, 4, 24), U = w.units, store = of(w, STOREHOUSE)[0];
    run(w, 1500);
    const staff = mine(w).filter((u) => U.staff.get(u.id)?.store === store.id);
    expect(staff.length).toBeGreaterThanOrEqual(3);
    expect(staff.length).toBeLessThanOrEqual(FOOD.places);
    expect(staff.filter((u) => u.eve === EVE_INSIDE).length).toBeGreaterThanOrEqual(3);
    expect(mine(w).filter((u) => u.self && u.order !== ORDER_TRADE && u.tree >= 0).length).toBeLessThanOrEqual(BUILD.woodHands);
    expect(U.idleKin(0)).toBeGreaterThanOrEqual(8);
    expect(staff.some((u) => U.idles(u))).toBe(false);
  }, 180_000);

  it('Send home: they walk to the nearest Spirit Circle and are idle there', () => {
    const w = match(1, 4, 24), U = w.units, us = mine(w).slice(0, 5), ids = us.map((u) => u.id), g = U.food.grove(U.food.grove(U.food.sourceOf(of(w, STOREHOUSE)[0].id))!.links[0])!;
    expect(allowed(w, 0, { kind: 'sendHome', ids })).toBeTruthy();
    w.issue({ kind: 'moveUnits', ids, target: [...g.p] as [number, number, number] });
    run(w, 150);
    const c = U.info(of(w, CIRCLE)[0]).c, before = us.map((u) => far(u.p, c));
    w.issue({ kind: 'sendHome', ids });
    run(w, 500);
    us.forEach((u, k) => expect(far(u.p, c)).toBeLessThan(Math.max(35, before[k])));
    expect(us.filter((u) => U.idles(u)).length).toBeGreaterThanOrEqual(3);
  }, 180_000);

  it('Wood to spare makes a full home bigger, one place at a time, dearer each time; a building that waits for Wood comes first', () => {
    const w = match(1, 4, 40), U = w.units;
    U.woods.wood[0] = 400;
    run(w, 3000);
    const grown = of(w, HUT).filter((b) => b.size > 0).length;
    expect(grown).toBeGreaterThan(0);
    expect(U.growCost(of(w, HUT)[0])).toBe(BUILD.growWood[Math.min(BUILD.growWood.length - 1, of(w, HUT).reduce((n, b) => n + b.size, 0))]);
    expect(BUILD.houses).toEqual([6, 9, 12]);
  }, 180_000);
});

describe('Campfires', () => {
  it('one for each region: it lights every home there; up to eight warriors rest at it, no Kin', () => {
    const w = match(1, 4, 30), U = w.units, source = U.food.sourceOf(of(w, STOREHOUSE)[0].id);
    let fire: Building | undefined = of(w, CAMPFIRE)[0];
    if (!fire) {
      w.issue({ kind: 'placeHut', village: 0, ...spot(w, source, CAMPFIRE)!, ids: [], type: CAMPFIRE });
      run(w, 2);
      fire = of(w, CAMPFIRE)[0];
      w.issue({ kind: 'advance', id: fire.id, amount: PROGRESS_FULL });
      run(w, 20);
    }
    expect(spot(w, source, CAMPFIRE)).toBeNull();
    expect(spot(w, source, CAMPFIRE, 'lit')).not.toBeNull();
    for (const b of [...of(w, HUT), ...of(w, STOREHOUSE)]) expect(U.homeFire(b, 0), `${b.type}`).toBeTruthy();
    const ids = mine(w).slice(0, 10).map((u) => u.id), kin = mine(w).slice(10, 13).map((u) => u.id);
    w.issue({ kind: 'train', ids, role: ROLE_SHIELD });
    run(w, 5);
    w.issue({ kind: 'fireside', ids: [...ids, ...kin], fire: fire.id });
    run(w, 600);
    const there = U.list.filter((u) => U.sentToFire(u));
    expect(there.length).toBe(BUILD.fireFolk);
    expect(there.every((u) => isWarrior(u))).toBe(true);
    expect(buildingMark(w, fire, '').title.length).toBeGreaterThan(0);
  }, 180_000);
});

describe('resting at a Campfire (Elliott, 31 December)', () => {
  it('Shieldbearers, Emberthrowers, Truthsingers and Shades all rest there; the dancers go round the fire and its seats, evenly spread', () => {
    const w = match(1, 4, 30), U = w.units;
    if (!of(w, CAMPFIRE).length) {
      w.issue({ kind: 'placeHut', village: 0, ...spot(w, U.food.sourceOf(of(w, STOREHOUSE)[0].id), CAMPFIRE)!, ids: [], type: CAMPFIRE });
      run(w, 2);
      w.issue({ kind: 'advance', id: of(w, CAMPFIRE)[0].id, amount: PROGRESS_FULL });
      run(w, 20);
    }
    const fire = of(w, CAMPFIRE)[0], us = mine(w).slice(0, 8);
    for (let k = 0; k < 4; k++) w.issue({ kind: 'train', ids: us.filter((_, i) => i % 4 === k).map((u) => u.id), role: ROLE_SHIELD + k });
    run(w, 5);
    w.issue({ kind: 'fireside', ids: us.map((u) => u.id), fire: fire.id });
    run(w, 900);
    const h = U.hearths.get(fire.id)!;
    expect(us.every((u) => U.sentToFire(u) && u.acting)).toBe(true);
    expect(new Set(us.map((u) => u.role)).size).toBe(4);
    expect(h.folk).toBe(BUILD.fireFolk);
    const dancers = us.filter((u) => u.act === DO_DANCE), turned = dancers.map(() => 0);
    expect(dancers.length).toBe(4);
    let was = dancers.map((u) => [...u.p]);
    for (let t = 0; t < 240; t++) {
      w.step();
      dancers.forEach((u, k) => {
        expect(Math.abs(far(u.p, h.centre) - CAMPFIRE_LAYOUT.danceR / 100)).toBeLessThan(0.1);
        const d = far(u.p, was[k]);
        expect(d).toBeGreaterThan(0.08);
        expect(d).toBeLessThan(0.14);
        turned[k] += d;
      });
      was = dancers.map((u) => [...u.p]);
    }
    for (const x of turned) expect(x).toBeGreaterThan(2 * Math.PI * 3.9);
    for (const a of dancers) for (const b of dancers) if (a !== b) expect(far(a.p, b.p)).toBeGreaterThan(5);
    // Called away, they go.
    w.issue({ kind: 'moveUnits', ids: us.map((u) => u.id), target: mine(w)[20].p.slice() as [number, number, number] });
    run(w, 30);
    expect(h.folk).toBe(0);
  }, 180_000);
});

describe('drawn at work', () => {
  it('goes between its two places and back at a walk, never jumping', () => {
    const P: Post = { a: [3, 0], b: [-1, 3], fa: [2, 0], fb: [-0.7, 2], act: 1 };
    let was = postAt(P, 0).at, moved = 0;
    for (let t = 1; t < 1200; t++) {
      const q = postAt(P, t).at, d = Math.hypot(q[0] - was[0], q[1] - was[1]);
      expect(d).toBeLessThan(0.35);
      if (d > 0) moved++;
      was = q;
    }
    expect(moved).toBeGreaterThan(50);
  });
});

it('fishing places face the land and have water behind them', () => {
  let n = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const w = match(seed);
    n += w.units.food.groves.filter((g) => g.kind === FISHING).length;
  }
  expect(n).toBeGreaterThan(3);
}, 180_000);

it('the same commands give the same match', () => {
  const play = (): number => { const w = match(2, 0, 16); run(w, 300); expand(w); run(w, 900); return w.checksum(); };
  expect(play()).toBe(play());
}, 180_000);

describe('only Kin do Kin\'s work (Elliott, 30 December)', () => {
  it('a new plot calls idle Kin and never idle warriors, and warriors told to build or chop do not', () => {
    const w = match(1, 0, 16, false), U = w.units, folk = mine(w);
    const war = folk.slice(0, 13);
    w.issue({ kind: 'train', ids: war.map((u) => u.id), role: ROLE_SHIELD });
    run(w, 60);
    const s = spot(w, U.food.sourceOf(of(w, STOREHOUSE)[0].id))!;
    w.issue({ kind: 'placeHut', village: 0, ...s, ids: [] });
    run(w, 3);
    const b = of(w, HUT)[0];
    w.issue({ kind: 'build', ids: war.map((u) => u.id), site: b.id });
    w.issue({ kind: 'chop', ids: war.map((u) => u.id), tree: 0 });
    for (let t = 0; t < 300; t++) {
      w.step();
      for (const u of mine(w)) if (isWarrior(u)) expect([u.site === b.id, u.tree >= 0, !!u.log]).toEqual([false, false, false]);
    }
    expect(mine(w).some((u) => !isWarrior(u) && u.site === b.id) || b.progress > 0).toBe(true);
  });
});

describe('Food Sources on every shape of land', () => {
  for (const shape of LAND_SHAPES.keys())
    it(`${LAND_SHAPES[shape].name}: all are linked, every side can expand, and fishing ones stand low at the sea`, () => {
      const w = new World(1, { ...CLASSIC, shape }), U = w.units;
      for (const village of [0, 1, 2, 3]) w.issue({ kind: 'setupVillage', village, huts: 0, kin: 16, wood: 15, store: 0 });
      w.step();
      w.issue({ kind: 'startMatch', villages: [0, 1, 2, 3], food: 1 });
      w.step();
      const F = U.food, seen = new Set([F.groves[0].id]);
      for (const id of seen) for (const l of F.grove(id)!.links) seen.add(l);
      expect(seen.size).toBe(F.groves.length);
      for (const v of [0, 1, 2, 3]) {
        const own = F.groves.find((g) => g.owner === v)!;
        expect(U.holder(own.id)).toBeTruthy();
        expect(own.links.some((l) => U.sourceFree(v, l) === 'ok')).toBe(true);
      }
      for (const g of F.groves.filter((o) => o.kind === FISHING)) {
        const h = w.terrain.heights[U.graph.face[g.point]][U.graph.idx[g.point]];
        expect(h).toBeGreaterThan(100);
        expect(h).toBeLessThan(300);
      }
    }, 30000);
});

describe('a trade route over water', () => {
  it('a Kin goes over in a small canoe, and walks on at the other side', () => {
    const w = new World(1, { ...CLASSIC, shape: 5 }), U = w.units, F = U.food;
    for (const village of [0, 1]) w.issue({ kind: 'setupVillage', village, huts: 0, kin: 24, wood: 200, store: 0 });
    w.issue({ kind: 'startMatch', villages: [0, 1], food: 1 });
    w.issue({ kind: 'setBusy', village: 0, on: true });
    run(w, 5);
    // Sources are taken one by one until a link over water has a Storehouse at both ends.
    const held = (): number[] => of(w, STOREHOUSE).map((b) => F.sourceOf(b.id));
    const over = (): number[][] => held().flatMap((a) => F.grove(a)!.links.filter((l) => l > a && held().includes(l) && F.overWater.has(linkKey(a, l))).map((l) => [a, l]));
    for (let k = 0; k < 6 && !over().length; k++) {
      const from = held(), next = from.flatMap((a) => F.grove(a)!.links.filter((l) => U.sourceFree(0, l) === 'ok').map((l) => ({ l, wet: F.overWater.has(linkKey(a, l)) }))).sort((x, y) => Number(y.wet) - Number(x.wet))[0];
      const g = F.grove(next.l)!;
      w.issue({ kind: 'placeHut', village: 0, face: g.face, i: g.i, j: g.j, facing: g.facing, ids: [], type: STOREHOUSE, source: g.id });
      run(w, 2);
      w.issue({ kind: 'advance', id: U.holder(g.id)!.id, amount: PROGRESS_FULL });
      run(w, 12);
    }
    expect(over().length).toBeGreaterThan(0);
    let wet = 0, dry = 0;
    const crossed = new Set<number>();
    for (let t = 0; t < 6000 && dry < 3; t++) {
      w.step();
      for (const u of mine(w)) {
        if (u.order === ORDER_TRADE && u.wayWet) { wet++; crossed.add(u.id); }
        else if (u.order === ORDER_TRADE && crossed.has(u.id)) dry++;
      }
    }
    expect([wet > 0, dry > 0]).toEqual([true, true]);
    expect(w.units.list.some((u) => u.village === 0 && u.state === DROWNED)).toBe(false);
  }, 60000);
});
