// Population over time for one simple player with no enemy (step 266, the Food web): builds a Hut whenever its Storehouses allow
// one more, and takes the next linked Food Source when they do not, up to STORES of them.
// SEEDS=1-3 MINUTES=25 STORES=4 (1: stays at home) CAP=150 WAR=pct (share trained) node tools/pop-player.mjs
import { createServer } from 'vite';
const E = process.env, num = (k, d) => Number(E[k] ?? d);
const [from, to] = (E.SEEDS || '1').split('-').map(Number), minutes = num('MINUTES', 25), stores = num('STORES', 4), war = num('WAR', 0);
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { World } = await server.ssrLoadModule('/src/sim/world.ts');
  const { STOREHOUSE } = await server.ssrLoadModule('/src/sim/buildings.ts');
  for (let s = from; s <= (to ?? from); s++) {
    const w = new World(s), U = w.units;
    for (const village of [0, 1]) w.issue({ kind: 'setupVillage', village, huts: 0, kin: 16, wood: 15, store: 0 });
    w.issue({ kind: 'setBusy', village: 0, on: true });
    w.issue({ kind: 'startMatch', villages: [0, 1], food: 1 });
    w.step();
    U.popCap = num('CAP', 150);
    let ms = 0, worst = 0;
    const rows = [];
    const hut = () => {
      for (const S of U.settled.values()) if (S.village === 0)
        for (let r = 5; r < 14; r++) for (let di = -r; di <= r; di++) for (const dj of [-r, r]) {
          const at = { face: S.store.face, i: S.store.i + di, j: S.store.j + dj, facing: 0 };
          if (U.canPlaceHut(0, at.face, at.i, at.j, 0) === 'ok') return w.issue({ kind: 'placeHut', village: 0, ...at, ids: [] });
        }
    };
    const store = () => {
      const own = [...U.settled.values()].filter((S) => S.village === 0);
      const next = own.length < stores ? own.flatMap((S) => U.food.grove(S.source).links).find((l) => U.sourceFree(0, l) === 'ok') : undefined;
      const g = next === undefined ? undefined : U.food.grove(next);
      if (g) w.issue({ kind: 'placeHut', village: 0, face: g.face, i: g.i, j: g.j, facing: g.facing, ids: [], type: STOREHOUSE, source: g.id });
    };
    for (let t = 0; t < minutes * 600; t++) {
      if (t % 100 === 50) {
        const open = w.buildings.list.filter((b) => U.villageOfSite(b) === 0 && U.siteOpen(b)).length, all = U.hutsAll(0);
        if (open < 2 && all.n < all.of) hut();
        else if (!open) store();
        const idle = U.list.filter((u) => u.village === 0 && U.isFree(u)).at(-1);
        if (war && idle && (U.population[0] - U.kinPop[0]) * 100 < U.population[0] * war) w.issue({ kind: 'train', ids: [idle.id], role: 1 });
      }
      const at = performance.now();
      w.step();
      const took = performance.now() - at;
      ms += took;
      worst = Math.max(worst, took);
      if (t % 1800 === 1799) {
        const homes = w.buildings.list.filter((b) => b.type === 0 && U.villageOfSite(b) === 0);
        rows.push(`   ${(t + 1) / 600} min: ${U.population[0]} people, ${U.housing[0]} places, Huts ${[0, 1, 2].map((z) => homes.filter((b) => b.size === z).length).join('/')}, wood ${U.woods.wood[0]}, idle ${U.idleKin(0)}, mana ${Math.round(U.spells.tribes[0].income / 1000)}`);
      }
    }
    console.log(`seed ${s}, ${stores} Storehouses: step ${(ms / w.tick).toFixed(2)} ms, worst ${worst.toFixed(0)}\n${rows.join('\n')}`);
  }
} finally { await server.close(); }
