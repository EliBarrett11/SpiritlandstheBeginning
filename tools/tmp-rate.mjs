import { createServer } from 'vite';
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { World } = await server.ssrLoadModule('/src/sim/world.ts');
  const { Rival } = await server.ssrLoadModule('/src/ai/rival.ts');
  for (const s of [1, 2, 3]) {
    const w = new World(s), U = w.units; U.popCap = 17;
    w.issue({ kind: 'setupVillage', village: 0, huts: 0, kin: 16, wood: 23 }); w.issue({ kind: 'setBusy', village: 0, on: true });
    const plan = new Rival(w, 0, 1, 1); plan.tune = { ...plan.tune, storesAt: [0, 0] };
    let f0 = 0, w0 = 0, hist = [];
    for (let t = 0; t < 7000; t++) {
      if (t === 2) U.placeGroves([0, 1]);
      if (t > 2 && t % 50 === 1) plan.storehouse(plan.people(), plan.ownBuildings(), true);
      w.step();
      if (t % 600 === 599) { const q = U.stores[0].filter((q) => q.food); hist.push(q.map((q) => `${U.food.stored(q.id)}f${w.woods.pile.get(q.id) ?? 0}w`).join('/') + ` g${U.list.filter((u) => u.order === 14).length}c${U.list.filter((u) => u.order === 5).length}`); }
    }
    const b = U.stores[0].filter((q) => q.food).map((q) => { const g = U.grovesNear(U.building(q.id)); const M = (a, c) => Math.round(Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]) / 5243); return `store ${M(q.drop, U.villagePos(0))} m out, groves ${g.map((x) => M(x.p, q.drop))}, herds ${U.herdsNear(U.building(q.id)).map((h) => M(h.p, q.drop))}`; });
    console.log(s, hist.join(' | '), b.join('; '));
  }
} finally { await server.close(); }
