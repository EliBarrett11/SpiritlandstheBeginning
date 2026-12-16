// npm run ai:duel (step 15a): headless duels between two computer rivals, no browser, no GPU.
//   SEEDS=1-10 MINUTES=30 LEVELS=normal,normal npm run ai:duel
// Prints one line a duel and a summary; writes docs/perf/ai-duel.json.
import { createServer } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';

const range = (s) => {
  const [a, b] = s.split('-').map(Number);
  return Array.from({ length: (b ?? a) - a + 1 }, (_, k) => a + k);
};
const seeds = range(process.env.SEEDS || '1-10');
const minutes = Number(process.env.MINUTES || 30);
const LV = { easy: 0, normal: 1, hard: 2 };
const levels = (process.env.LEVELS || 'normal,normal').split(',').map((x) => LV[x.trim()] ?? 1);

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
try {
  const { runDuel } = await server.ssrLoadModule('/src/ai/duel.ts');
  const out = [];
  const wins = [0, 0, 0];
  for (const seed of seeds) {
    const t0 = Date.now();
    const r = runDuel(seed, minutes * 600, levels);
    const s = r.sides.map((x) => `v${x.village}: kin ${x.kin} war ${x.warriors} huts ${x.huts} lodges ${x.lodges} lost ${x.lost} died ${x.died} waves ${x.waves} out ${x.outposts} back ${x.retreats} casts ${x.casts}/${x.spellKinds} kinds, her deaths ${x.callerDeaths} flights ${x.flights}`);
    console.log(`seed ${seed}: ${r.winner >= 0 ? `side ${r.winner} WON at ${Math.round(r.endedAt / 600)} min` : r.ahead < 0 ? 'even' : `side ${r.ahead} ahead`} (${((Date.now() - t0) / 1000).toFixed(1)} s)  ${s.join('  |  ')}`);
    wins[r.ahead < 0 ? 2 : r.ahead]++;
    out.push(r);
  }
  console.log(`\nside 0 ahead ${wins[0]}, side 1 ahead ${wins[1]}, even ${wins[2]} (of ${seeds.length}; ${minutes} min each; levels ${levels.join(',')})`);
  mkdirSync('docs/perf', { recursive: true });
  writeFileSync('docs/perf/ai-duel.json', JSON.stringify({ minutes, levels, wins, duels: out }, null, 1));
} finally {
  await server.close();
}
