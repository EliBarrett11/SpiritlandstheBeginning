// Population over time in AI duels (step 38 tuning probe).
import { createServer } from 'vite';
const seeds = (process.env.SEEDS || '1-2').split('-').map(Number);
const minutes = Number(process.env.MINUTES || 50);
const lv = (process.env.LEVELS || 'hard,hard').split(',').map((x) => ({ easy: 0, normal: 1, hard: 2 })[x]);
const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
try {
  const { runDuel } = await server.ssrLoadModule('/src/ai/duel.ts');
  const { BUILD } = await server.ssrLoadModule('/src/sim/economy.ts');
  if (process.env.BIRTH) BUILD.birthTicks = process.env.BIRTH.split(',').map(Number);
  if (process.env.GROW) BUILD.growTicks = process.env.GROW.split(',').map(Number);
  if (process.env.PEACE) { const { RIVAL } = await server.ssrLoadModule('/src/ai/rival.ts'); for (const t of RIVAL) { t.firstWave = 1e9; t.spells = []; } }
  console.log('birth', BUILD.birthTicks, 'grow', BUILD.growTicks);
  for (let s = seeds[0]; s <= (seeds[1] ?? seeds[0]); s++) {
    const rows = [];
    const r = runDuel(s, minutes * 600, lv, [0, 1], (w) => {
      if ((w.tick - 1) % 3000 !== 0) return;
      const U = w.units;
      const hs = w.buildings.list.filter((b) => b.type === 0 && U.capOf(b)); const oc = [0, 1].map((v) => { const l = hs.filter((b) => U.villageOfSite(b) === v); return `${l.length}huts(${[0, 1, 2].map((z) => l.filter((b) => b.size === z).length).join('/')}) w${w.woods.wood[v]} ${U.food.on ? `food ${U.foodOf(v)} ${['HUNGRY', 'content', 'well'][U.food.fed[v]]} stores ${U.storehouses(v)} ate ${U.food.eaten[v]} ` : ''}jobs ${Object.entries(U.list.filter((u) => u.village === v && u.role === 0 && u.type === 0 && u.state === 0).reduce((a, u) => { a[u.order] = (a[u.order] ?? 0) + 1; return a; }, {})).map((e) => e.join(':')).join(',')} ${(l.reduce((a, b) => a + (U.occupants?.get(b.id) ?? 0), 0) / Math.max(1, l.length)).toFixed(1)}in`; });
      rows.push(`\n  ${(w.tick - 1) / 600}m ${U.population[0]}/${U.population[1]} (h${U.housing[0]}/${U.housing[1]}) ${oc.join(' ')}`);
    }, 0, Number(process.env.FOOD ?? 1));
    console.log(`seed ${s} end ${r.endedAt}: ` + rows.join('  '));
  }
} finally { await server.close(); }
