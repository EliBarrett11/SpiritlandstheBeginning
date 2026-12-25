// Step 130: population over time for one careful player with no enemy: 6 Kin chop, a new Hut goes down when housing runs
// short, the rest live at home (so they speed the births). SEEDS=1-3 MINUTES=55 BIRTH=a,b,c GROW=a,b WAR=pct (share trained) ROOM=n (housing kept free).
// Step 145: FOOD=0 no food in the match, 1 Storehouses and the Food slider on Enough, 2 on Plenty, 3 food ignored.
import { createServer } from 'vite';
const seeds = (process.env.SEEDS || '1-1').split('-').map(Number);
const minutes = Number(process.env.MINUTES || 55), war = Number(process.env.WAR || 0), room = Number(process.env.ROOM || 4), food = Number(process.env.FOOD ?? 1);
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { World } = await server.ssrLoadModule('/src/sim/world.ts');
  const { BUILD, FOOD } = await server.ssrLoadModule('/src/sim/economy.ts');
  const { Rival } = await server.ssrLoadModule('/src/ai/rival.ts');
  if (process.env.TUNE) Object.assign(FOOD, JSON.parse(process.env.TUNE)); // e.g. TUNE='{"growTicks":75}'
  if (process.env.BIRTH) BUILD.birthTicks = process.env.BIRTH.split(',').map(Number);
  if (process.env.GROW) BUILD.growTicks = process.env.GROW.split(',').map(Number);
  for (let s = seeds[0]; s <= (seeds[1] ?? seeds[0]); s++) {
    const w = new World(s), U = w.units;
    w.issue({ kind: 'setupVillage', village: 0, huts: 3, kin: 12, wood: 5 });
    w.issue({ kind: 'setBusy', village: 0, on: true });
    w.issue({ kind: 'workPlan', village: 0, woodPct: 30, keepFree: 4 });
    const plots = new Rival(w, 0, food === 2 ? 2 : 1, 1); // (only for its choice of plots)
    if (food) w.issue({ kind: 'workPlan', village: 0, woodPct: 30, keepFree: 4, food: food === 3 ? 0 : food });
    const fed = [0, 0, 0];
    let row = '', full = -1;
    for (let t = 0; t < minutes * 600; t++) {
      if (t === 2 && food) U.placeGroves([0, 1]);
      if (t % 50 === 31 && (food === 1 || food === 2)) plots.storehouse(plots.people(), plots.ownBuildings(), true);
      if (U.food.on) fed[U.food.fed[0]]++;
      if (t % 50 === 1) {
        const open = w.buildings.list.filter((b) => b.kin && b.fromSize < 0 && b.progress < 1000).length;
        if (!open && U.housing[0] - U.kinPop[0] < room) {
          const p = plots.findPlot(0);
          if (p) w.issue({ kind: 'placeHut', village: 0, ...p, ids: [], type: 0 });
        }
        const kin = U.list.filter((u) => u.village === 0 && u.role === 0 && u.state === 0);
        const army = U.population[0] - U.kinPop[0];
        if (war && t > 6000 && army * 100 < U.population[0] * war) w.issue({ kind: 'train', ids: [kin.filter((u) => u.order === 2).at(-1)?.id ?? 0], role: 1 });
      }
      w.step();
      if (t % 3000 === 20) {
        const hs = w.buildings.list.filter((b) => U.capOf(b));
        row += ` ${Math.round(t / 600)}m:${U.population[0]}(${hs.length}h${[0, 1, 2].map((z) => hs.filter((b) => b.size === z).length).join('/')} ${(hs.reduce((a, b) => a + (U.occupants.get(b.id) ?? 0), 0) / hs.length).toFixed(1)}in w${w.woods.wood[0]}${food ? ` ${['HUNGRY', 'content', 'well'][U.food.fed[0]]} ${U.foodOf(0)}/${U.storehouses(0)}s ${U.list.filter((u) => u.order === 14).length} gather` : ''})`;
      }
      if (U.population[0] >= 100) { full = t; break; }
    }
    console.log(`birth ${BUILD.birthTicks} grow ${BUILD.growTicks} war ${war} food ${food} (${fed.map((n) => Math.round((n * 100) / Math.max(1, fed[0] + fed[1] + fed[2]))).join('/')}% hungry/content/well) seed ${s}: 100 at ${full < 0 ? '-' : (full / 600).toFixed(1)} min;${row}`);
  }
} finally { await server.close(); }
