// npm run perf:9b (step 9b): the building test scene. 400 units: the player's village (match start, then 60 Kin:
// 30 building 8 Huts, 20 chopping, the rest living), Huts growing and births, the other three villages living
// (~113 Kin each). One Kin selected (its portrait renders). At the closest, mid and planet zoom, by day (10:00) and at
// 21:00: frame and GPU times, the worst frame, the portrait's cost, and the rules' CPU per tick (average and worst).
// Writes docs/perf/${STEP}-scene.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, openGame, printWrongGpuWarning, startPreview } from './launch.mjs';

// Step 10a: --lodges (npm run perf:10a) adds the lodges and writes step-10a.
const LODGES_ON = process.env.LODGES === '1' || process.argv.includes('--lodges');
const STEP = process.env.STEP || (LODGES_ON ? 'step-10a' : 'step-09b');
const REC_MS = Number(process.env.REC_MS || 8000);
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
const r2 = (v) => (v === null || v === undefined || Number.isNaN(v) ? null : Math.round(v * 100) / 100);

const preview = await startPreview();
let browser;
try {
  const launched = await launchBrowser();
  browser = launched.browser;
  // 12 + 344 stand-ins; 6 more small Huts and 44 more Kin for the player below: 400 units, 56 of them the player's
  // (housing 36 at first, 68 once the 8 sites are built, so births start as they finish).
  const { page, errors } = await openGame(browser, 'perf=1&start=match&village=small&standins=356&edge=0');
  await page.evaluate(() => {
    const g = window.__game;
    g.setClock(10, 0);
    g.village.setup(0, 6, 0, 0);
    g.kin.issue({ kind: 'spawnKin', village: 0, count: 44, wander: true });
    g.village.addWood(0, 80);
  });
  await sleep(1500);
  const setup = await page.evaluate(() => {
    const g = window.__game;
    const plots = g.village.findPlots(0, 8, 7, 7);
    const v0 = g.villages[0];
    const own = g.wood.own();
    const units = g.kin.list();
    const near = own.map((id) => {
      const u = units.find((x) => x.id === id);
      const n = Math.hypot(...u.p);
      return { id, d: Math.hypot(...u.p.map((x, k) => x / n - v0[k])) };
    }).sort((a, b) => a.d - b.d).map((u) => u.id);
    // 30 builders over 8 sites (4, 4, 4, 4, 4, 4, 3, 3), 20 choppers on 20 trees, the rest living.
    let k = 0;
    plots.forEach((p, s) => {
      const n = s < 6 ? 4 : 3;
      g.village.place(0, p, near.slice(k, k + n));
      k += n;
    });
    const trees = g.wood.treesNear(v0, 90).slice(0, 20);
    trees.forEach(([t], i) => g.wood.chop([near[k + i]], t));
    return { plots: plots.length, builders: k, choppers: trees.length, selected: near[near.length - 1] };
  });
  console.log('setup', JSON.stringify(setup));
  // Step 10a (LODGES=1): all four lodges finished round the village, and four more being built by Kin (Busy on).
  const LODGES = LODGES_ON;
  if (LODGES) {
    // After the setup's Hut plots have landed (a command lands on the next tick); the finished ones first, then the sites.
    await new Promise((r) => setTimeout(r, 1000));
    const done = await page.evaluate(() => window.__game.village.placeLodges(true));
    await new Promise((r) => setTimeout(r, 1000));
    const sites = await page.evaluate(() => window.__game.village.placeLodges(false));
    const lodges = [done, sites];
    console.log('lodges', JSON.stringify(lodges));
  }
  await sleep(1000);
  // A minute of real play first (the start Huts full long enough to grow; sites levelled and built; births). Not
  // fast-forwarded: a burst of ticks fills the heap and the garbage collector then pauses frames being measured.
  await page.evaluate((id) => window.__game.kin.select([id]), setup.selected);
  console.log(`Letting it run (${Number(process.env.WARM_S || 70)} s)...`);
  await sleep(Number(process.env.WARM_S || 70) * 1000);

  const settle = async () => {
    for (let i = 0; i < 40 && (await page.evaluate(() => window.__game.terrainPending())) > 0; i++) await sleep(500);
    await sleep(2000);
  };
  const record = async (ms = REC_MS) => {
    await page.evaluate(() => {
      window.__game.village.resetRuleTimes();
      window.__game.startRecording();
    });
    await sleep(ms);
    const r = await page.evaluate(() => window.__game.stopRecording());
    const rules = await page.evaluate(() => window.__game.village.ruleTimes());
    const hitches = [];
    for (let i = 0; i < r.frameMs.length; i++) if (r.frameMs[i] > 20) hitches.push({ frame: i, ms: r2(r.frameMs[i]), during: r.detail?.[i] });
    return { frameMs: r2(mean(r.frameMs)), worstMs: r2(Math.max(...r.frameMs)), gpuMs: r2(mean(r.gpuMs)), frames: r.frameMs.length, rules, hitches };
  };
  const VIEWS = [
    ['closest', 0],
    ['mid', 70],
    ['planet', 700],
  ];
  const out = {};
  for (const [when, hour] of [['day', 10], ['night', 21]]) {
    await page.evaluate((h) => window.__game.setClock(h, 0), hour);
    for (const [name, altitude] of VIEWS) {
      await page.evaluate(({ alt, lodgeView }) => {
        const g = window.__game;
        const st = g.village.state();
        const site = st.huts.find((h) => h.village === 0 && h.kin === 1) ?? st.huts.find((h) => h.village === 0);
        // Step 10a: centred on the lodges when there are some.
        const lodges = lodgeView ? g.village.lodgeCentre() : null;
        g.setView({ dir: lodges ?? (site ? site.dir : g.villages[0]), altitude: alt, heading: 30 });
      }, { alt: altitude, lodgeView: LODGES });
      await settle();
      const r = await record();
      const info = await page.evaluate(() => {
        const g = window.__game;
        const st = g.village.state();
        const b = window.__perf.budget;
        const pick = (n) => b.find((x) => x.name === n)?.measuredMs ?? null;
        return {
          kin: st.kin, housing: st.housing, births: st.births, wood: st.wood,
          huts: st.huts.filter((h) => h.village === 0).map((h) => ({ size: h.size, from: h.fromSize, p: h.progress, crew: h.crew, res: h.residents, cap: h.cap })),
          kinStats: g.kin.stats(),
          buildingStats: g.huts.stats(), lodgesDone: g.village.lodgesDone(),
          cpuMs: { portrait: pick('Portrait'), buildings: pick('Buildings'), units: pick('Units'), groundRedo: pick('Ground redo'), orders: pick('Orders'), rules: pick('Game rules and interface') },
          groundRedo: g.village.groundRedo().slice(-6),
        };
      });
      const key = `${when}-${name}`;
      out[key] = {
        hour, altitude, avgFps: r2(1000 / r.frameMs), avgFrameMs: r.frameMs, worstFrameMs: r.worstMs, gpuMs: r.gpuMs, frames: r.frames,
        rulesTickAvgMs: r2(r.rules.avg), rulesTickWorstMs: r2(r.rules.worst), ticks: r.rules.n,
        framesOver20Ms: r.hitches.length, hitches: r.hitches.slice(0, 5), ...info,
      };
      const hs = out[key].huts;
      console.log(key, JSON.stringify({ ...out[key], huts: `${hs.length} huts: ${hs.filter((h) => h.from >= 0).length} growing, ${hs.filter((h) => h.p < 1000 && h.from < 0).length} building`, kinStats: undefined, hitches: out[key].hitches.map((h) => h.ms), groundRedo: undefined }));
    }
  }
  const perf = await page.evaluate(() => window.__perf);
  const wrong = printWrongGpuWarning(perf);
  const result = {
    step: STEP, date: new Date().toISOString(), gpu: perf.gpu, backend: perf.backend, canvas: perf.canvas, wrongGpu: wrong,
    scene: '400 units: village 0 with 60 Kin (30 building 8 Huts, 20 chopping), its start Huts growing, births; 3 villages living (~113 Kin each); one Kin selected (portrait)' + (LODGES ? '; step 10a: the four lodges finished and four more being built (Busy on)' : ''),
    views: out, errors: errors.slice(0, 10),
  };
  mkdirSync('docs/perf', { recursive: true });
  writeFileSync(`docs/perf/${STEP}-scene.json`, JSON.stringify(result, null, 2));
  console.log(`wrote docs/perf/${STEP}-scene.json`);
} finally {
  await browser?.close();
  preview.kill();
}
