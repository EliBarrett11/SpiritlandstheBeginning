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
  if (process.env.GROW) BUILD.growFullTicks = process.env.GROW.split(',').map(Number);
  if (process.env.PEACE) { const { RIVAL } = await server.ssrLoadModule('/src/ai/rival.ts'); for (const t of RIVAL) { t.firstWave = 1e9; t.spells = []; } }
  console.log('birth', BUILD.birthTicks, 'grow', BUILD.growFullTicks);
  for (let s = seeds[0]; s <= (seeds[1] ?? seeds[0]); s++) {
    const rows = [];
    const r = runDuel(s, minutes * 600, lv, [0, 1], (w) => {
      if ((w.tick - 1) % 3000 !== 0) return;
      const U = w.units;
      rows.push(`${(w.tick - 1) / 600}m ${U.population[0]}/${U.population[1]} (h${U.housing[0]}/${U.housing[1]})`);
    });
    console.log(`seed ${s} end ${r.endedAt}: ` + rows.join('  '));
  }
} finally { await server.close(); }
