import { createServer } from 'vite';
const E = process.env, server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { World } = await server.ssrLoadModule('/src/sim/world.ts');
  const { Rival } = await server.ssrLoadModule('/src/ai/rival.ts');
  const { BUILD, FOOD } = await server.ssrLoadModule('/src/sim/economy.ts');
  const w = new World(Number(E.SEED ?? 1)), U = w.units; U.popCap = 150;
  w.issue({ kind: 'setupVillage', village: 0, huts: 0, kin: 16, wood: 23 }); w.issue({ kind: 'setBusy', village: 0, on: true });
  const plan = new Rival(w, 0, 1, 1); plan.tune = { ...plan.tune, storesAt: [0, 22] };
  let births = 0;
  const M = (a, c) => Math.round(Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]) / 1722);
  const state = new Map(), sum = {};
  for (let t = 0; t < Number(E.MIN ?? 10) * 600; t++) {
    if (t === 2) U.placeGroves([0, 1]);
    if (t > 2 && t % 50 === 1) {
      const own = plan.ownBuildings(), open = own.filter((b) => b.fromSize < 0 && b.progress < 1000);
      if (own.some((b) => b.type === 0)) plan.storehouse(plan.people(), own, open.length < 3);
      const huts = open.filter((b) => b.type === 0).length;
      if (open.length < 3 && U.housing[0] + huts * 6 - U.population[0] < 10) { const p = plan.findPlot(0); if (p) w.issue({ kind: 'placeHut', village: 0, ...p, ids: [], type: 0 }); }
    }
    w.step();
    for (const u of U.list) if (u.village === 0 && u.type === 0 && u.role === 0) { const k = `${u.order}.${u.job}${u.basket ? 'b' : ''}${u.log ? 'l' : ''}${u.acting ? 'a' : ''}${u.order === 14 ? '.' + u.act : ''}`; sum[k] = (sum[k] ?? 0) + 1; }
    if (t % 600 === 599) { console.log(`${(t + 1) / 600}m ${U.population[0]} people, housing ${U.housing[0]} homes ${w.buildings.list.filter((b) => U.capOf(b)).length}`, U.stores[0].map((q) => `${U.food.stored(q.id)}f${w.woods.pile.get(q.id) ?? 0}w`).join('/'), Object.entries(sum).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}:${(n / 600).toFixed(1)}`).join(' '), 'sites', w.buildings.list.filter((b) => U.siteOpen(b)).map((b) => `${b.type}:${b.progress}:${b.siteWood}+${b.woodUsed}/${b.woodNeed}`).join(' ')); for (const k in sum) delete sum[k]; }
  }
  console.log(U.stores[0].map((q) => `store ${M(q.drop, U.villagePos(0))} m`).join(), 'groves', U.food.groves.map((g) => U.stores[0].map((q) => M(g.p, q.drop)).join('/')).join(' '));
} finally { await server.close(); }
