// Step 45 probe: the rules' tick and the AI's think time as tribes grow towards 200 each (4 tribes, 285 m planet).
// NIGHT=0 (no night) TRIBES=4 MINUTES=30 SEED=1 LEVEL=hard BIRTH=a,b,c (fast births to reach the cap) PEACE=1 (no waves/spells) CAP=200
import { createServer } from 'vite';
import { Session } from 'node:inspector/promises';
import fs from 'node:fs';
const profFrom = Number(process.env.PROFILE_FROM || 0);
const ses = profFrom ? new Session() : null;
if (ses) { ses.connect(); await ses.post('Profiler.enable'); await ses.post('Profiler.setSamplingInterval', { interval: 200 }); }
const tribes = Number(process.env.TRIBES || 4), minutes = Number(process.env.MINUTES || 30), seed = Number(process.env.SEED || 1);
const level = { gentle: 0, easy: 1, normal: 2, hard: 3, ruthless: 4, wrath: 5 }[process.env.LEVEL || 'ruthless'];
const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
try {
  const pc = await server.ssrLoadModule('/src/sim/planetConstants.ts');
  const p = pc.planetFor(tribes); pc.setPlanetSize(p.radiusM, p.grid);
  const { BUILD } = await server.ssrLoadModule('/src/sim/economy.ts');
  BUILD.popCap = Number(process.env.CAP || 200);
  if (process.env.BIRTH) BUILD.childTicks = process.env.BIRTH.split(',').map(Number);
  const RV = await server.ssrLoadModule('/src/ai/rival.ts');
  if (process.env.PEACE) for (const t of RV.RIVAL) { t.firstWave = 1e9; t.spells = []; }
  const { World } = await server.ssrLoadModule('/src/sim/world.ts');
  const w = new World(seed);
  const sides = [0, 1, 2, 3].slice(0, tribes);
  for (const v of sides) { w.issue({ kind: 'setupVillage', village: v, huts: 4, kin: 16, wood: 5 }); w.issue({ kind: 'spawnCaller', village: v }); }
  w.issue({ kind: 'startMatch', villages: sides, popCap: BUILD.popCap, night: Number(process.env.NIGHT ?? 1) });
  const rs = sides.map((v) => new RV.Rival(w, v, level, RV.nearestSide(w, v, sides)));
  let seg = [], ai = [];
  console.log(`planet ${p.radiusM} m, grid ${p.grid}, ${tribes} tribes, cap ${BUILD.popCap}`);
  for (let t = 1; t <= minutes * 600; t++) {
    if (ses && t === profFrom * 600) await ses.post('Profiler.start');
    const a0 = performance.now(); for (const r of rs) r.step(); const a1 = performance.now(); w.step(); const a2 = performance.now();
    ai.push(a1 - a0); seg.push(a2 - a1);
    if (t % 1200 === 0) {
      const s = [...seg].sort((a, b) => a - b), q = (k) => s[Math.min(s.length - 1, Math.floor(s.length * k))].toFixed(2);
      const avg = (x) => (x.reduce((a, b) => a + b, 0) / x.length).toFixed(2);
      const alive = w.units.list.filter((u) => u.state === 0).length;
      console.log(`${t / 600}m pop ${sides.map((v) => w.units.population[v]).join('/')} alive ${alive} | rules avg ${avg(seg)} p50 ${q(0.5)} p99 ${q(0.99)} worst ${s[s.length - 1].toFixed(1)} ms | AI avg ${avg(ai)} ms`);
      seg = []; ai = [];
      if (w.match.endedAt >= 0) break;
    }
  }
  if (ses) { const { profile } = await ses.post('Profiler.stop'); fs.writeFileSync(process.env.PROFILE_OUT || '/tmp/late.cpuprofile', JSON.stringify(profile)); }
} finally { await server.close(); }
