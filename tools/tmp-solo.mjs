import { createServer } from 'vite';
const E = process.env;
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { runDuel } = await server.ssrLoadModule('/src/ai/duel.ts');
  for (const seed of E.SEEDS.split(',').map(Number)) {
    let row = '', L = Number(E.LEVEL);
    const r = runDuel(seed, Number(E.MIN ?? 25) * 600, [L, L], [0, 1], (w) => {
      const U = w.units;
      if (w.tick % 3000 < 10) row += ` ${Math.round(w.tick / 600)}m ` + [0, 1].map((v) => `${U.population[v]}(${U.population[v] - U.kinPop[v]}w ${w.buildings.list.filter((b) => U.capOf(b) && U.villageOfSite(b) === v).length}h ${(U.stores[v] ?? []).filter((s) => s.food).map((s) => `${U.food.stored(s.id)}/${w.woods.pile.get(s.id) ?? 0}`).join(',')})`).join(' v ') + ';';
    }, 0, 1, 1, 0, [], { huts: 0, kin: 16, wood: Number(E.WOOD), store: 0 });
    console.log(E.NAME, 'L', L, 'seed', seed, row, 'died', r.sides.map((s) => s.died).join('/'), r.winner >= 0 ? `won ${Math.round(r.endedAt / 600)}` : '');
  }
} finally { await server.close(); }
