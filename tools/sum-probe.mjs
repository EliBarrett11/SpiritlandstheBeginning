// Step 45: world checksums over a 4-tribe Hard free-for-all (fast births), to prove a speed-up changes nothing.
// TRIBES=4 MINUTES=20 SEED=1
import { createServer } from 'vite';
import { Session } from 'node:inspector/promises';
import fs from 'node:fs';
const profFrom = Number(process.env.PROFILE_FROM || 0);
const ses = profFrom ? new Session() : null;
if (ses) { ses.connect(); await ses.post('Profiler.enable'); await ses.post('Profiler.setSamplingInterval', { interval: 200 }); }
const tribes = Number(process.env.TRIBES || 4), minutes = Number(process.env.MINUTES || 20), seed = Number(process.env.SEED || 1);
const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
try {
  const pc = await server.ssrLoadModule('/src/sim/planetConstants.ts');
  const p = pc.planetFor(tribes); pc.setPlanetSize(p.radiusM, p.grid);
  const { BUILD } = await server.ssrLoadModule('/src/sim/economy.ts');
  BUILD.birthTicks = [300, 250, 200];
  const RV = await server.ssrLoadModule('/src/ai/rival.ts');
  const { World } = await server.ssrLoadModule('/src/sim/world.ts');
  if (process.env.NOSKIP) (await server.ssrLoadModule('/src/sim/vision.ts')).Vision.skipCovered = false;
  const vhash = () => { let h = 2166136261; for (const a of [...w.vision.visible, ...w.vision.explored]) for (let i = 0; i < a.length; i++) h = Math.imul(h ^ a[i] ^ (i & 255), 16777619) >>> 0; return h; };
  const w = new World(seed);
  const sides = [0, 1, 2, 3].slice(0, tribes);
  for (const v of sides) { w.issue({ kind: 'setupVillage', village: v, huts: 3, kin: 12, wood: 5 }); w.issue({ kind: 'spawnCaller', village: v }); }
  w.issue({ kind: 'startMatch', villages: sides, popCap: 200 });
  const rs = sides.map((v) => new RV.Rival(w, v, 2, RV.nearestSide(w, v, sides)));
  let ms = 0; const out = [];
  for (let t = 1; t <= minutes * 600; t++) {
    if (ses && t === profFrom * 600) await ses.post('Profiler.start');
    for (const r of rs) r.step();
    const a = performance.now(); w.step(); ms += performance.now() - a;
    if (t % 1200 === 0) { out.push(`${t / 600}m ${w.checksum()} v${vhash()} pop ${sides.map((v) => w.units.population[v]).join('/')} ${(ms / 1200).toFixed(2)}ms`); ms = 0; }
  }
  if (ses) { const { profile } = await ses.post('Profiler.stop'); fs.writeFileSync(process.env.PROFILE_OUT || '/tmp/late.cpuprofile', JSON.stringify(profile)); }
  console.log(out.join('\n'));
} finally { await server.close(); }
