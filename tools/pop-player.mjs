// Population over time for one careful player with no enemy (step 247): new Huts go down while fewer places are free than ROOM or
// ROOMPCT of the people, at most SITES at a time, a Campfire where homes have none, and Storehouses by a computer tribe's plan
// (STORES: how many people for each; "0" is the starting food only). MODE=settle puts every other Hut beside the newer ones, else Outposts carry their food home.
// SEEDS=1-3 MINUTES=40 CAP=150 WAR=pct (share trained) HUTS=0 WOOD=23 (the default start) FIRES=0 LINES=1 (why) TUNE='{"childTicks":800}'.
import { createServer } from 'vite';
const E = process.env, num = (k, d) => Number(E[k] ?? d);
const seeds = (E.SEEDS || '1-1').split('-').map(Number), minutes = num('MINUTES', 40), war = num('WAR', 40), room = num('ROOM', 6), roomPct = num('ROOMPCT', 20), sites = num('SITES', 3), cap = num('CAP', 150);
const stores = (E.STORES || '0,30,45').split(',').map(Number), settle = E.MODE === 'settle';
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { World } = await server.ssrLoadModule('/src/sim/world.ts');
  const { BUILD } = await server.ssrLoadModule('/src/sim/economy.ts');
  const { Rival } = await server.ssrLoadModule('/src/ai/rival.ts');
  if (E.TUNE) Object.assign(BUILD, JSON.parse(E.TUNE));
  for (let s = seeds[0]; s <= (seeds[1] ?? seeds[0]); s++) {
    const w = new World(s), U = w.units;
    U.popCap = cap;
    w.issue({ kind: 'setupVillage', village: 0, huts: num('HUTS', 0), kin: 16, wood: num('WOOD', 23) });
    w.issue({ kind: 'setBusy', village: 0, on: true });
    const plan = new Rival(w, 0, 1, 1); // (only for its choice of plots)
    plan.tune = { ...plan.tune, storesAt: stores, carryBelow: settle ? 0 : 1000, carryCm: 40000 };
    let row = '', full = -1, ms = 0, worst = 0;
    const hit = {};
    for (let t = 0; t < minutes * 600; t++) {
      if (t === 2) U.placeGroves([0, 1]);
      if (t > 2 && t % 50 === 1) {
        const own = plan.ownBuildings(), people = plan.people();
        const open = own.filter((b) => b.fromSize < 0 && b.progress < 1000);
        if (own.some((b) => b.type === 0)) plan.storehouse(people, own, open.length < sites);
        const huts = open.filter((b) => b.type === 0).length, bare = E.FIRES === '0' ? null : plan.bareHomes(own);
        const place = (type, at) => { const p = plan.findPlot(type, at) ?? plan.findPlot(type); if (p) w.issue({ kind: 'placeHut', village: 0, ...p, ids: [], type }); if (E.LOG) console.log((t / 600).toFixed(1), 'place', type, !!p, 'people', U.population[0], 'places', U.housing[0], 'open', open.map((b) => `${b.type}:${b.progress}:${b.siteWood}+${b.woodUsed}/${b.woodNeed}:${U.crewOf(b.id)}`).join(' '), 'wood', U.stores[0].map((q) => U.storeFree(q)).join(',')); };
        if (bare) place(bare[0], bare[1]);
        else if (open.length < sites && U.housing[0] + huts * BUILD.houses[0] - U.population[0] < Math.max(room, (U.population[0] * roomPct) / 100)) {
          // Beside the Storehouse with the most food for each home it serves (those on their way there counted).
          const homes = own.filter((b) => b.type === 0), near = (q) => homes.filter((b) => U.homeStoreNear(b, 0)?.id === q.id || (b.progress < 1000 && plan.bPos(b).reduce((n, x, k) => n + (x - q.drop[k]) ** 2, 0) < (45 * 1722) ** 2)).length;
          const best = settle ? U.stores[0].filter((q) => q.food && U.supplied(q)).sort((a, b) => (U.food.stored(b.id) + 20) / (near(b) + 1) - (U.food.stored(a.id) + 20) / (near(a) + 1))[0] : null;
          place(0, best ? w.buildings.list.find((b) => b.id === best.id) : null);
        }
        const army = U.population[0] - U.kinPop[0], idle = U.list.filter((u) => u.village === 0 && U.isFree(u)).at(-1);
        if (war && t > 6000 && idle && army * 100 < U.population[0] * war) w.issue({ kind: 'train', ids: [idle.id], role: 1 });
        // Its warriors sit at the fires.
        if (E.FIRES !== '0' && t % 200 === 1) for (const h of U.hearths.values()) {
          const free = U.list.filter((u) => u.village === 0 && u.role === 1 && u.state === 0 && u.order === 0 && !u.hearth).slice(0, 20 - h.folk);
          if (free.length && h.homes.length) w.issue({ kind: 'fireside', ids: free.map((u) => u.id), fire: h.id });
        }
      }
      const at = performance.now();
      w.step();
      const took = performance.now() - at;
      ms += took;
      if (took > worst) worst = took;
      if (t % 3000 === 2999) {
        const hs = w.buildings.list.filter((b) => U.capOf(b)), us = U.list.filter((u) => u.village === 0 && u.state === 0);
        row += E.LINES ? `\n   ${(t + 1) / 600}m: ${U.population[0]} people, places ${U.housing[0]}, homes ${[0, 1, 2].map((z) => hs.filter((b) => b.size === z).length).join('/')} (${hs.filter((b) => b.opened).length} fed), stores ${U.stores[0].filter((q) => q.food).map((q) => `${U.food.stored(q.id)}f+${w.woods.stored?.(q.id) ?? U.storeFree(q)}w`).join(' ')}, light ${[...U.homeLight.values()].join(',')}, pray ${U.prayersOf(0).length}, free ${us.filter((u) => U.isFree(u)).length}; ${U.stores[0].map((q) => `${q.id}:${hs.filter((b) => U.homeStoreNear(b, 0)?.id === q.id).length}h ${us.filter((u) => U.worksFor(u.id, q.id, 1)).length}F${us.filter((u) => U.worksFor(u.id, q.id, 2)).length}W`).join(' ')}, routes ${[...U.food.routes.values()].map((r) => `${r.from}>${r.to}:${U.food.stored(r.from)}f${U.carriersOn(r)}t${r.cut ? "cut" : ""}`).join(' ')}, sites ${hs.length ? w.buildings.list.filter((b) => U.siteOpen(b)).length : 0}, orders ${JSON.stringify(us.filter((u) => u.role === 0).reduce((a, u) => ((a[u.order] = (a[u.order] ?? 0) + 1), a), {}))}` : ` ${(t + 1) / 600}m:${U.population[0]}`;
      }
      for (const n of [50, 100, 150]) if (!hit[n] && U.population[0] >= n) hit[n] = (t / 600).toFixed(1);
      if (U.population[0] >= cap) { full = t; break; }
    }
    console.log(`seed ${s} ${settle ? 'settle' : 'home'} stores ${stores} war ${war}: ${[50, 100, 150].map((n) => `${n}@${hit[n] ?? '-'}`).join(' ')} | step ${(ms / Math.max(1, w.tick)).toFixed(2)} ms, worst ${worst.toFixed(0)};${row}`);
  }
} finally { await server.close(); }
