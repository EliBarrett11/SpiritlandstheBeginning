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
const LV = { gentle: 0, easy: 1, normal: 2, hard: 3, ruthless: 4, wrath: 5 };
const levels = (process.env.LEVELS || 'normal,normal').split(',').map((x) => LV[x.trim()] ?? 2);
// FOOD=0: without food (step 145). NIGHT=0: without night (step 157).
// VILLAGES=2,3: which village sites the rivals play (step 40: 3 or 4 make a free-for-all) (0 Bison, 1 Lion, 2 Serpent, 3 Owl; default 0,1).
const villages = (process.env.VILLAGES || '0,1').split(',').map(Number);

// LAND=22203-a000000000: the planet's settings, as in a planet code (step 264: the fifth figure is the land's shape).
// START=circle|small|large: what each side starts with (step 221; default small). WILD=0..3 wild men.
const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
try {
  const { runDuel } = await server.ssrLoadModule('/src/ai/duel.ts');
  const { START_SIZES } = await server.ssrLoadModule('/src/ui/matchSetup.ts');
  const { CLASSIC, parsePlanetCode } = await server.ssrLoadModule('/src/sim/planetSettings.ts');
  const land = parsePlanetCode(process.env.LAND || '')?.settings ?? CLASSIC;
  const { huts, kin, wood, store } = START_SIZES.find((x) => x.key === (process.env.START || 'small'));
  const out = [];
  const wins = villages.map(() => 0).concat(0);
  for (const seed of seeds) {
    const t0 = Date.now();
    const r = runDuel(seed, minutes * 600, levels, villages, undefined, Number(process.env.WILD ?? 0), Number(process.env.FOOD ?? 1), Number(process.env.NIGHT ?? 1), 0, [], { huts, kin, wood, store }, land);
    const s = r.sides.map((x) => `v${x.village}: kin ${x.kin} war ${x.warriors} huts ${x.huts} lodges ${x.lodges} lost ${x.lost} died ${x.died} waves ${x.waves} out ${x.outposts} back ${x.retreats} casts ${x.casts}/${x.spellKinds} kinds, her deaths ${x.callerDeaths} flights ${x.flights}`);
    console.log(`seed ${seed}: ${r.winner >= 0 ? `side ${r.winner} WON at ${Math.round(r.endedAt / 600)} min` : r.ahead < 0 ? 'even' : `side ${r.ahead} ahead`} (${((Date.now() - t0) / 1000).toFixed(1)} s)  ${s.join('  |  ')}`);
    wins[r.ahead < 0 ? villages.length : r.ahead]++;
    out.push(r);
  }
  console.log(`\n${villages.map((v, k) => `side ${k} ahead ${wins[k]}`).join(', ')}, even ${wins[villages.length]} (of ${seeds.length}; ${minutes} min each; levels ${levels.join(',')}; villages ${villages.join(',')})`);
  mkdirSync('docs/perf', { recursive: true });
  writeFileSync(process.env.OUT || 'docs/perf/ai-duel.json', JSON.stringify({ minutes, levels, wins, duels: out }, null, 1));
} finally {
  await server.close();
}
