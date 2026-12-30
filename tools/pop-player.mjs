// Population over time for one careful player with no enemy (step 254): new Huts go down while fewer places are free than ROOM or
// ROOMPCT of the people, at most SITES at a time, beside a Storehouse with Food for them; full homes are clicked bigger as Wood
// allows; a Campfire where homes have none; Food sources are taken by a computer tribe's plan (STORES: how many people for each;
// "0" is the first source only). MODE=settle builds Storehouses there, else Outposts feed the first one's homes.
// SEEDS=1-3 MINUTES=40 CAP=150 WAR=pct (share trained) HUTS=0 WOOD=23 (the default start) FIRES=0 LINES=1 (why) TUNE='{"childTicks":1400}'.
import { createServer } from 'vite';
const E = process.env, num = (k, d) => Number(E[k] ?? d);
const seeds = (E.SEEDS || '1-1').split('-').map(Number), minutes = num('MINUTES', 40), war = num('WAR', 40), room = num('ROOM', 6), roomPct = num('ROOMPCT', 20), sites = num('SITES', 3), cap = num('CAP', 150);
const stores = (E.STORES || '0,30,45').split(',').map(Number), settle = E.MODE === 'settle';
const own_ = (w, U) => w.buildings.list.filter((b) => b.type >= 11 && b.state !== 3 && U.villageOfSite(b) === 0);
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
    plan.tune = { ...plan.tune, storesAt: stores, carryRows: settle ? 0 : 9, carryCm: 40000 };
    let row = '', full = -1, ms = 0, worst = 0;
    const hit = {};
    for (let t = 0; t < minutes * 600; t++) {
      if (t === 2) U.placeGroves([0, 1]);
      if (t > 2 && t % 50 === 1) {
        const own = plan.ownBuildings(), people = plan.people();
        const open = own.filter((b) => b.fromSize < 0 && b.progress < 1000);
        plan.storehouse(people, own, open.length < sites);
        plan.growHomes(own);
        const huts = open.filter((b) => b.type === 0).length, bare = E.FIRES === '0' ? null : plan.bareHomes(own);
        const place = (type, at) => { const p = plan.findPlot(type, at) ?? plan.findPlot(type); if (p) w.issue({ kind: 'placeHut', village: 0, ...p, ids: [], type }); if (E.LOG) console.log((t / 600).toFixed(1), 'place', type, !!p, 'people', U.population[0], 'places', U.housing[0], 'open', open.map((b) => `${b.type}:${b.progress}:${b.siteWood}+${b.woodUsed}/${b.woodNeed}:${U.crewOf(b.id)}`).join(' '), 'wood', U.pileFree(0)); };
        if (bare) place(bare[0], bare[1]);
        else if (open.length < sites && U.housing[0] + huts * BUILD.houses[0] - U.population[0] < Math.max(room, (U.population[0] * roomPct) / 100)) {
          const r = plan.roomyStore(own);
          if (r || U.population[0] > U.housing[0] + huts * 4) place(0, r);
        }
        const army = U.population[0] - U.kinPop[0], idle = U.list.filter((u) => u.village === 0 && U.isFree(u)).at(-1);
        if (war && t > 6000 && idle && army * 100 < U.population[0] * war) w.issue({ kind: 'train', ids: [idle.id], role: 1 });
        // Its warriors sit at the fires.
        if (E.FIRES !== '0' && t % 200 === 1) for (const h of U.hearths.values()) {
          const free = U.list.filter((u) => u.village === 0 && u.role === 1 && u.state === 0 && (u.order === 0 || u.order === 2) && !u.hearth).slice(0, 20 - h.folk);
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
        row += E.LINES ? `\n   ${(t + 1) / 600}m: ${U.population[0]} people, places ${U.housing[0]}, homes ${[0, 1, 2].map((z) => hs.filter((b) => b.size === z).length).join('/')} (${hs.filter((b) => U.homeFed(b)).length} fed), wood ${U.pileFree(0)}, light ${[...U.homeLight.values()].join(',')}, pray ${U.prayersOf(0).length}, free ${us.filter((u) => U.isFree(u)).length}; ${own_(w, U).map((b) => `${b.type === 12 ? 'out' : 'store'}${b.id}:${U.settlement(b.id)?.homes.length ?? '-'}h feeds ${U.feeds(b.id)} ${U.handsAt(b.id, 1)}/${U.gatherersWanted(b)}G ${U.handsAt(b.id, 3)}/${U.tradersWanted(b)}T ${U.food.routes.get(b.id)?.metres ?? ''}m`).join(' | ')}, sites ${hs.length ? w.buildings.list.filter((b) => U.siteOpen(b)).length : 0}, orders ${JSON.stringify(us.filter((u) => u.role === 0).reduce((a, u) => ((a[u.order] = (a[u.order] ?? 0) + 1), a), {}))}` : ` ${(t + 1) / 600}m:${U.population[0]}`;
      }
      for (const n of [50, 100, 150]) if (!hit[n] && U.population[0] >= n) hit[n] = (t / 600).toFixed(1);
      if (U.population[0] >= cap) { full = t; break; }
    }
    console.log(`seed ${s} ${settle ? 'settle' : 'home'} stores ${stores} war ${war}: ${[50, 100, 150].map((n) => `${n}@${hit[n] ?? '-'}`).join(' ')} | step ${(ms / Math.max(1, w.tick)).toFixed(2)} ms, worst ${worst.toFixed(0)};${row}`);
  }
} finally { await server.close(); }
