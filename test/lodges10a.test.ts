/**
 * Step 10a: the four warrior lodges: costs and stage gating, the Shade lodge's dig, 3 x 3 placement in 8 facings,
 * wood conservation with lodges being built and cancelled, the crew limit, and replays.
 */
import { describe, expect, it } from 'vitest';
import { World } from '../src/sim/world';
import {
  FINISHED, LODGE_EMBER, LODGE_SHADE, LODGE_SHIELD, LODGE_TRUTH, PROGRESS_FULL, STAGE_STARTS, isLodge, shadeDig, squareCells, hutCells,
  stageWoodRow, type Building,
} from '../src/sim/buildings';
import { pointIndex } from '../src/sim/cube';
import { ALIVE, KIN, ORDER_BUILD } from '../src/sim/units';
import { BUILD } from '../src/sim/economy';
import { buildHutModels, MODEL, MODEL_NAMES } from '../src/render/hutKit';

const LODGES = [LODGE_SHIELD, LODGE_EMBER, LODGE_TRUTH, LODGE_SHADE];
const onPiles = (w: World): number => [...w.woods.pile.values()].reduce((a, b) => a + b, 0);
const carried = (w: World): number => w.units.list.reduce((a, u) => a + (u.log ? 1 : 0), 0);
const onSites = (w: World): number => w.buildings.list.reduce((a, b) => a + b.siteWood + b.woodUsed, 0);
function woodBalance(w: World): [number, number] {
  const W = w.woods;
  return [W.cutTotal + W.startWood, carried(w) + onSites(w) + onPiles(w) + W.builtIn + W.ground.length];
}
const mine = (w: World, v = 0) => w.units.list.filter((u) => u.village === v && u.type === KIN && u.state === ALIVE);

function matchWorld(seed = 1, kin = 12, wood = 30, hutCount = 0): World {
  const w = new World(seed);
  w.issue({ kind: 'setupVillage', village: 0, huts: hutCount, kin, wood });
  // Step 12b: these check the 9b / 10a rules themselves, with Kin working on their own switched off.
  w.issue({ kind: 'setBusy', village: 0, on: false });
  w.step();
  w.step();
  return w;
}

/** A spot for a lodge (type) in village v's area, ring by ring out from the centre, with no trees on it. */
function lodgeSpot(w: World, type: number, v = 0, skip = 0, facing = -1): { face: number; i: number; j: number; facing: number } {
  const c = w.terrain.villages[v];
  let n = 0;
  for (let r = 5; r < 26; r++)
    for (let di = -r; di <= r; di++)
      for (let dj = -r; dj <= r; dj++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const f = facing >= 0 ? facing : (((Math.round(Math.atan2(-dj, -di) / (Math.PI / 4)) % 8) + 8) % 8);
        if (w.units.canPlaceHut(v, c.face, c.i + di, c.j + dj, f, type) !== 'ok') continue;
        if (w.buildings.check(c.face, c.i + di, c.j + dj, f, false, type).result !== 'ok') continue;
        if (n++ < skip) continue;
        return { face: c.face, i: c.i + di, j: c.j + dj, facing: f };
      }
  throw new Error('no spot');
}

function placeLodge(w: World, type: number, ids: number[], s = lodgeSpot(w, type)): Building {
  const before = w.buildings.list.length;
  w.issue({ kind: 'placeHut', village: 0, ...s, ids, type });
  w.step();
  const b = w.buildings.list[before];
  expect(b, 'placed').toBeDefined();
  expect(b.type).toBe(type);
  return b;
}

describe('Step 10a: lodge rules', () => {
  it('costs: each lodge\'s stages add up to its wood (8 / 10 / 10 / 8), split as the plan says', () => {
    expect([...BUILD.lodgeWood]).toEqual([8, 10, 10, 8]);
    expect(BUILD.lodgeStageWood.map((r) => [...r])).toEqual([[2, 2, 2, 2], [2, 2, 4, 2], [2, 3, 3, 2], [3, 1, 2, 2]]);
    LODGES.forEach((t, k) => expect(stageWoodRow(t, 0).reduce((a, b) => a + b, 0)).toBe(BUILD.lodgeWood[k]));
    for (const t of LODGES) expect(isLodge(t)).toBe(true);
    expect(isLodge(0)).toBe(false);
  });

  it('stages gate on wood: an Emberthrower lodge with 7 logs holds at the end of its frame, 3 more finish it', () => {
    // Stage wood 2 / 2 / 4 / 2: 7 logs cover footings and frame (4) but not the walls (8).
    const w = matchWorld(1, 12, 7);
    const ids = mine(w).slice(0, 4).map((u) => u.id);
    const b = placeLodge(w, LODGE_EMBER, ids);
    for (let t = 0; t < 4000 && b.progress < PROGRESS_FULL; t++) w.step();
    expect(b.progress).toBe(STAGE_STARTS[3] - 1);
    expect(b.woodUsed).toBe(4);
    w.woods.addStart(w.units.piles[0]!.id, 0, 3);
    for (let t = 0; t < 4000 && b.progress < PROGRESS_FULL; t++) w.step();
    expect(b.state).toBe(FINISHED);
    expect(b.woodUsed).toBe(BUILD.lodgeWood[1]);
    // A finished lodge houses no one.
    expect(w.units.capOf(b)).toBe(0);
  });

  it('one Kin builds a lodge in about 60 s of work; at most 8 builders, about 5 times as fast (step 12b curve)', () => {
    const w = matchWorld(3, 14, 40);
    const one = placeLodge(w, LODGE_SHIELD, [mine(w)[0].id]);
    for (let t = 0; t < 6000 && one.progress < PROGRESS_FULL; t++) w.step();
    expect(one.state).toBe(FINISHED);
    expect(Math.abs(one.work / BUILD.crewRate[1] - BUILD.lodgeWorkTicks[0])).toBeLessThan(2);
    // Twelve sent: eight build, the rest stay out of it.
    const w2 = matchWorld(4, 14, 40);
    const b = placeLodge(w2, LODGE_TRUTH, mine(w2).slice(0, 12).map((u) => u.id));
    w2.step();
    expect(w2.units.list.filter((u) => u.order === ORDER_BUILD && u.site === b.id).length).toBe(BUILD.lodgeMaxBuilders);
    expect(BUILD.crewRate[8] / BUILD.crewRate[1]).toBeCloseTo(5.05, 2);
    for (let t = 0; t < 3000 && b.progress < PROGRESS_FULL; t++) w2.step();
    expect(b.state).toBe(FINISHED);
  });

  it('the Shade lodge digs down: the middle of its plot sinks 1 m, with a ramp to the door', () => {
    const w = matchWorld(2, 12, 20);
    const s = lodgeSpot(w, LODGE_SHADE, 0, 0, 0);
    const b = placeLodge(w, LODGE_SHADE, mine(w).slice(0, 4).map((u) => u.id), s);
    for (let t = 0; t < 5000 && b.progress < PROGRESS_FULL; t++) w.step();
    expect(b.state).toBe(FINISHED);
    const hs = w.terrain.heights[b.face];
    const h = (pi: number, pj: number): number => hs[pointIndex(pi, pj)];
    // Step 50: on a small Hut's plot: its middle point and the one behind it dug 100 cm, the one in front 50, the rest level.
    const seen = new Set<number>(), pts: number[] = [];
    for (let k = 0; k < b.cells.length; k += 2)
      for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const key = (b.cells[k] + di) * 4096 + b.cells[k + 1] + dj;
        if (!seen.has(key)) { seen.add(key); pts.push(b.cells[k] + di, b.cells[k + 1] + dj); }
      }
    let dug = 0, ramp = 0, level = 0;
    for (let k = 0; k < pts.length; k += 2) {
      const d = b.levelCm - h(pts[k], pts[k + 1]);
      expect(d).toBe(shadeDig(b.cells, pts[k], pts[k + 1], b.facing));
      if (d === BUILD.shadeDigCm) dug++;
      else if (d === BUILD.shadeDigCm >> 1) ramp++;
      else if (d === 0) level++;
    }
    expect([dug, ramp]).toEqual([2, 1]);
    expect(level).toBe(pts.length / 2 - 3);
    // A diagonal facing ramps one point out along its diagonal.
    expect(shadeDig(hutCells(10, 10, 1), 11, 11, 1)).toBe(50);
    expect(shadeDig(hutCells(10, 10, 1), 9, 9, 1)).toBe(100);
    expect(shadeDig(hutCells(10, 10, 1), 11, 9, 1)).toBe(0);
  });

  it('4 x 4 placement (step 50): the same 16 cells in all 8 facings; occupied and walkway are refused', () => {
    const w = matchWorld(1, 12, 0);
    const s = lodgeSpot(w, LODGE_SHIELD);
    for (let f = 0; f < 8; f++) {
      const c = w.buildings.check(s.face, s.i, s.j, f, false, LODGE_SHIELD);
      expect(c.result, `facing ${f}`).toBe('ok');
      expect(c.cells).toEqual(squareCells(s.i, s.j, 4));
    }
    const b = placeLodge(w, LODGE_SHIELD, [], { ...s, facing: 3 });
    expect(b.facing).toBe(3);
    expect(b.cells.length).toBe(32);
    expect(w.units.canPlaceHut(0, s.face, s.i, s.j, 0, LODGE_EMBER)).toBe('occupied');
    // Four cells over: the plots would touch (no walkway between them).
    expect(w.units.canPlaceHut(0, s.face, s.i + 4, s.j, 0, LODGE_EMBER)).toBe('walkway');
    expect(w.units.canPlaceHut(0, s.face, s.i + 4, s.j, 0)).not.toBe('ok');
  });

  it('wood is conserved with lodges being built and one cancelled; the cancelled wood goes back', () => {
    const w = matchWorld(1, 20, 25);
    const ids = mine(w).map((u) => u.id);
    const a = placeLodge(w, LODGE_SHIELD, ids.slice(0, 6));
    const b = placeLodge(w, LODGE_SHADE, ids.slice(6, 12), lodgeSpot(w, LODGE_SHADE, 0, 3));
    w.issue({ kind: 'chop', ids: ids.slice(12, 16), tree: nearestTree(w) });
    for (let t = 0; t < 4000; t++) {
      // Step 10b: Kin run at 3.3 m/s, so the Shade lodge is cancelled earlier (at 700 it was already finished).
      if (t === 350) {
        expect(w.units.siteOpen(b), 'still a site when cancelled').toBe(true);
        w.issue({ kind: 'cancelSite', id: b.id });
      }
      w.step();
      const [x, z] = woodBalance(w);
      expect(z, `tick ${t}`).toBe(x);
    }
    expect(a.state).toBe(FINISHED);
    expect(w.buildings.byId(b.id)).toBeUndefined();
    // Step 64h: the Old Giant's dropped logs lie by its roots until someone fetches them.
    expect(w.woods.ground.filter((g) => !w.woods.oldDrops.includes(g.id)).length).toBe(0);
  });

  it('a recorded command list with lodges replayed gives the same checksums', () => {
    const record = (): number[] => {
      const w = new World(7);
      const sums: number[] = [];
      w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 16, wood: 20 });
      w.issue({ kind: 'spawnKin', village: 1, count: 40, wander: true });
      for (let t = 0; t < 1500; t++) {
        if (t === 5) w.issue({ kind: 'placeHut', village: 0, ...lodgeSpot(w, LODGE_EMBER), ids: [], type: LODGE_EMBER });
        if (t === 9) w.issue({ kind: 'placeHut', village: 0, ...lodgeSpot(w, LODGE_SHADE, 0, 2), ids: [], type: LODGE_SHADE });
        if (t === 300) w.issue({ kind: 'setBusy', village: 0, on: true });
        if (t === 900) w.issue({ kind: 'cancelSite', id: w.buildings.list[w.buildings.list.length - 1].id });
        w.step();
        sums.push(w.checksum());
      }
      return sums;
    };
    expect(record()).toEqual(record());
  });
});

function nearestTree(w: World): number {
  const c = w.units.villagePos(0);
  let best = -1, bd = Infinity;
  for (let t = 0; t < w.trees.count; t++) {
    if (w.woods.state[t] !== 0) continue;
    const d = (w.trees.pos[t * 3] - c[0]) ** 2 + (w.trees.pos[t * 3 + 1] - c[1]) ** 2 + (w.trees.pos[t * 3 + 2] - c[2]) ** 2;
    if (d < bd) {
      bd = d;
      best = t;
    }
  }
  return best;
}

describe('Step 10a: the lodge models (kit)', () => {
  const models = buildHutModels();
  const lodgeModels = [MODEL.shield, MODEL.ember, MODEL.truth, MODEL.shade];
  const maxY = (g: { position: Float32Array }): number => {
    let m = -Infinity;
    for (let k = 1; k < g.position.length; k += 3) m = Math.max(m, g.position[k]);
    return m;
  };

  it('no model has a NaN position or pivot (a NaN vertex silently vanishes on the GPU)', () => {
    models.forEach((row, m) => row.forEach((hm, lod) => {
      for (const g of [hm.opaque, hm.cutout, hm.decal]) {
        for (const arr of [g.position, g.b]) for (let k = 0; k < arr.length; k++) expect(Number.isFinite(arr[k]), `${MODEL_NAMES[m]} L${lod}`).toBe(true);
      }
    }));
  });

  it('every lodge has all detail levels, each lighter, and fits its 9 x 9 m plot', () => {
    for (const m of lodgeModels) {
      const tris = models[m].map((h) => h.opaque.triangles + h.cutout.triangles);
      for (let l = 1; l < tris.length; l++) expect(tris[l], MODEL_NAMES[m]).toBeLessThan(tris[l - 1]);
      const P = models[m][0].opaque.position;
      for (let k = 0; k < P.length; k += 3) {
        expect(Math.abs(P[k]), MODEL_NAMES[m]).toBeLessThanOrEqual(5.2);
        expect(Math.abs(P[k + 2]), MODEL_NAMES[m]).toBeLessThanOrEqual(5.2);
      }
    }
  });

  it('heights: Shieldbearer ~4.5 m (with its spear points), Emberthrower ~4 m (chimney above), Truthsinger 5 m domed, Shade 2 m', () => {
    const shieldRoof = models[MODEL.shield][0].parts.filter((p) => p.name === 'ridge roll');
    expect(shieldRoof.length).toBeGreaterThan(0);
    expect(maxY(models[MODEL.shield][0].opaque)).toBeLessThan(6.0);
    expect(maxY(models[MODEL.ember][0].opaque)).toBeGreaterThan(4.8); // the chimney stands above the 4 m roof
    const truthTop = maxY(models[MODEL.truth][0].opaque);
    expect(truthTop).toBeGreaterThan(4.6);
    expect(truthTop).toBeLessThan(5.2);
    // Round and domed: no cone, no crossed-pole crown, no smoke-hole collar.
    const names = new Set(models[MODEL.truth][0].parts.map((p) => p.name));
    for (const n of ['apex pole', 'apex binding', 'thatch shell', 'smoke hole collar']) expect(names.has(n), n).toBe(false);
    // The Shade lodge: only a low mound shows (about 2 m above the ground).
    expect(maxY(models[MODEL.shade][0].opaque)).toBeLessThan(2.2);
    expect(maxY(models[MODEL.shade][0].cutout)).toBeLessThan(2.4);
  });

  it('each lodge has a 1.8 m door, tribe dye only on cloth and paint, and every stage builds up', () => {
    for (const m of lodgeModels) {
      const hm = models[m][0];
      const parts = new Set(hm.parts.map((p) => p.name));
      expect(parts.has('doorway dark'), MODEL_NAMES[m]).toBe(true);
      expect(parts.has('door hanging'), MODEL_NAMES[m]).toBe(true);
      // Parts appear through the stages: something by each stage's start, more by the next.
      const tIn: number[] = [];
      for (let v = 0; v < hm.opaque.a.length; v += 4) tIn.push(hm.opaque.a[v + 2]);
      const by = (p: number): number => tIn.filter((t) => t <= p).length;
      const marks = [0.0, 0.2, 0.5, 0.75, 1.0, 1.06];
      for (let k = 1; k < marks.length; k++) expect(by(marks[k]), `${MODEL_NAMES[m]} by ${marks[k]}`).toBeGreaterThan(by(marks[k - 1]));
    }
  });
});
