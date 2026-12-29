// npm run perf:12a (step 12a): the 10b warriors scene (400 units) with the four land spells cast one after another
// near the player's village, by day (10:00) and at 21:00, each watched at the closest and at mid zoom (70 m): frame
// and GPU times, the worst frame and frames over 20 ms while the spell plays, the rules' CPU per tick (average and
// worst: the 4 ms rule), the spells' own CPU (the 'Spells' budget line) and the ground redo cost per spell.
// Writes docs/perf/${STEP}.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, openGame, printWrongGpuWarning, startPreview } from './launch.mjs';

const STEP = process.env.STEP || 'step-12a';
const REC_MS = Number(process.env.REC_MS || 8000);
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
const r2 = (v) => (v === null || v === undefined || Number.isNaN(v) ? null : Math.round(v * 100) / 100);

const preview = await startPreview();
let browser;
try {
  ({ browser } = await launchBrowser());
  // 12 own + 268 stand-ins in the other villages; 120 more Kin for the player: 400 (and the 4 Spiritcallers).
  // Each time and zoom gets a fresh scene (the spells change the ground for good).
  const scene = async () => {
  const { page, errors } = await openGame(browser, 'perf=1&start=match&village=small&standins=280&edge=0');
  await page.evaluate(() => {
    const g = window.__game;
    g.setClock(10, 0);
    g.village.setup(0, 8, 0, 0);
    g.kin.issue({ kind: 'spawnKin', village: 0, count: 120, wander: true });
    g.village.addWood(0, 80);
  });
  await sleep(1500);
  const lodges = await page.evaluate(() => window.__game.village.placeLodges(true));
  await sleep(1000);
  const setup = await page.evaluate(() => {
    const g = window.__game;
    const v0 = g.villages[0];
    const own = g.village.war.units().filter((u) => u.role === 0);
    const d = (u) => {
      const n = Math.hypot(...u.p);
      return Math.hypot(...u.p.map((x, k) => x / n - v0[k]));
    };
    own.sort((a, b) => d(a) - d(b));
    // 80 warriors (20 of each), from the Kin furthest out (the lodge lines call the nearest idle ones).
    const far = own.slice(-80).map((u) => u.id);
    for (let r = 1; r <= 4; r++) g.kin.issue({ kind: 'train', ids: far.slice((r - 1) * 20, r * 20), role: r });
    // Economy: 10 build 3 Hut plots, 10 chop.
    const near = own.slice(0, own.length - 80).map((u) => u.id);
    const plots = g.village.findPlots(0, 3, 7, 7);
    plots.forEach((p, s) => g.village.place(0, p, near.slice(s * 4, s * 4 + 4)));
    const trees = g.wood.treesNear(v0, 90).slice(0, 10);
    trees.forEach(([t], i) => g.wood.chop([near[12 + i]], t));
    return { warriors: far.length, plots: plots.length, choppers: trees.length, ember: far.slice(20, 40) };
  });
  await sleep(1500);
  // The four lodges train (5 in each line, one inside); 6 dummies 25 m out from the lodges, the 20 Emberthrowers on them.
  const ls = await page.evaluate(() => window.__game.village.war.lodges());
  await page.evaluate((ls) => {
    for (const l of ls) window.__game.kin.issue({ kind: 'trainCall', lodge: l.id, count: 5 });
  }, ls);
  const c = await page.evaluate(() => window.__game.village.lodgeCentre());
  const dummyIds = await page.evaluate(({ c, ember }) => {
    const g = window.__game;
    const R = 200;
    const v0 = g.villages[0];
    const t = c.map((x, k) => x - v0[k]);
    const tl = Math.hypot(...t) || 1;
    const along = (p, dir, m) => {
      const q = p.map((x, k) => x + (dir[k] * m) / R);
      const n = Math.hypot(...q);
      return q.map((x) => x / n);
    };
    const side = [c[1] * t[2] - c[2] * t[1], c[2] * t[0] - c[0] * t[2], c[0] * t[1] - c[1] * t[0]].map((x) => x / tl);
    for (let k = 0; k < 6; k++) g.village.war.placeDummy(along(along(c, t.map((x) => x / tl), 26), side, (k - 2.5) * 3));
    return { c, ember };
  }, { c, ember: setup.ember });
  await sleep(1000);
  const dummies = await page.evaluate(() => window.__game.village.war.dummies().map((d) => d.id));
  await page.evaluate(({ ember, dummies }) => {
    ember.forEach((id, k) => window.__game.kin.issue({ kind: 'attack', ids: [id], dummy: dummies[k % dummies.length] }));
  }, { ember: setup.ember, dummies });
  console.log('setup', JSON.stringify({ ...setup, ember: undefined, lodges: lodges.length, dummies: dummies.length, c: dummyIds.c }));
  const WARM = Number(process.env.WARM_S || 45);
  console.log(`Letting it run (${WARM} s)...`);
  await sleep(WARM * 1000);

  const settle = async (alt) => {
    for (let i = 0; i < 60; i++) {
      const s = await page.evaluate(() => ({ p: window.__game.terrainPending(), a: window.__game.camera().altitude }));
      if (s.p === 0 && Math.abs(s.a - Math.max(alt, 10)) < Math.max(1, alt * 0.02)) break;
      await sleep(500);
    }
    await sleep(1500);
  };
  const spots = await page.evaluate(() => {
    window.__game.spells.fill(0);
    return window.__game.spells.spots(0);
  });
  console.log('spots', JSON.stringify(spots));
  return { page, errors, settle, spots };
  };
  const toward = (d, e, m) => {
    const p = d.map((c, k) => c + ((e[k] - c) * m) / (Math.hypot(...e.map((x, k) => x - d[k])) * 200));
    const l = Math.hypot(...p);
    return p.map((c) => c / l);
  };
  const allErrors = [];
  let perf = null;
  const SPELLS = [['bridge', 0, 7000], ['level', 1, 6000], ['hunger', 2, 10000], ['mountain', 3, 16000]];
  const out = {};
  for (const [when, hour] of [['day', 10], ['night', 21]]) {
    for (const [name, altitude] of [['closest', 0], ['mid', 70]]) {
      if (process.env.ONLY && !process.env.ONLY.split(',').includes(`${when}-${name}`)) continue;
      const { page, errors, settle, spots } = await scene();
      await page.evaluate((h) => window.__game.setClock(h, 0), hour);
      const home = await page.evaluate(() => window.__game.villages[0]);
      for (const [spell, s, ms] of SPELLS) {
        const at = spell === 'bridge' ? spots.bridge?.to : spots[spell];
        if (!at) continue;
        // She stands at the bridge's start (or 22 m from the target, towards the village: never inside the bite).
        await page.evaluate(({ spell, from, at }) => {
          const g = window.__game;
          g.spells.fill(0);
          const id = g.spells.caller(0);
          const to = from ?? at;
          const l = Math.hypot(...to);
          g.kin.issue({ kind: 'moveUnits', ids: [id], target: to.map((x) => Math.round((x / l) * 344409)) });
        }, { spell, from: spell === 'bridge' ? spots.bridge.from : toward(at, home, 22), at });
        await page.evaluate(({ alt, at }) => window.__game.setView({ dir: at, altitude: alt, heading: 30 }), { alt: altitude, at });
        await settle(altitude);
        for (let i = 0; i < 40 && (await page.evaluate(() => window.__game.spells.callerInfo(0)?.order === 1)); i++) await sleep(500);
        // A 3 s baseline at the same view with no spell playing.
        await page.evaluate(() => window.__game.startRecording());
        await sleep(3000);
        const b0 = await page.evaluate(() => window.__game.stopRecording());
        const budget0 = await page.evaluate(() => Object.fromEntries(window.__perf.budget.map((x) => [x.name, x.measuredMs])));
        await page.evaluate(() => {
          window.__game.village.resetRuleTimes();
          window.__game.spells.resetCosts();
          window.__game.startRecording();
        });
        await page.evaluate(({ s, at }) => window.__game.spells.cast(s, at), { s, at });
        await sleep(ms);
        const r = await page.evaluate(() => window.__game.stopRecording());
        const budget1 = await page.evaluate(() => Object.fromEntries(window.__perf.budget.map((x) => [x.name, x.measuredMs])));
        const grew = Object.entries(budget1).map(([k, v]) => [k, r2((v ?? 0) - (budget0[k] ?? 0))]).filter(([, d]) => Math.abs(d) >= 0.05).sort((a, b) => b[1] - a[1]);
        const rules = await page.evaluate(() => window.__game.village.ruleTimes());
        const info = await page.evaluate(() => {
          const b = window.__perf.budget;
          const pick = (n) => b.find((x) => x.name === n)?.measuredMs ?? null;
          return { costs: window.__game.spells.costs(), state: window.__game.spells.state(), cpuMs: { spells: pick('Spells'), groundRedo: pick('Ground redo'), effects: pick('Effects'), fireLight: pick('Fire light'), rules: pick('Game rules and interface') } };
        });
        const pct = (a, q) => {
          const v = a.filter((x) => typeof x === 'number').sort((x, y) => x - y);
          return v.length ? r2(v[Math.min(v.length - 1, Math.floor(v.length * q))]) : null;
        };
        const cpuOf = (rec) => {
          const d = rec.detail ?? [];
          return { cpuAvg: r2(mean(d.map((x) => x?.cpuMs ?? 0))), cpuP95: pct(d.map((x) => x?.cpuMs), 0.95), renderAvg: r2(mean(d.map((x) => x?.renderMs ?? 0))), renderP95: pct(d.map((x) => x?.renderMs), 0.95), over20: rec.frameMs.filter((x) => x > 20).length, gpu: r2(mean(rec.gpuMs)) };
        };
        const hitches = [];
        for (let i = 0; i < r.frameMs.length; i++) if (r.frameMs[i] > 20) hitches.push({ frame: i, ms: r2(r.frameMs[i]), during: r.detail?.[i] });
        const key = `${when}-${name}-${spell}`;
        const redo = info.costs.redo[s];
        out[key] = {
          hour, altitude, spell, avgFps: r2(1000 / mean(r.frameMs)), avgFrameMs: r2(mean(r.frameMs)), worstFrameMs: r2(Math.max(...r.frameMs)), gpuMs: r2(mean(r.gpuMs)), frames: r.frameMs.length,
          framesOver20Ms: hitches.length, hitches: hitches.slice(0, 6),
          rulesTickAvgMs: r2(rules.avg), rulesTickWorstMs: r2(rules.worst), ticks: rules.n,
          groundRedo: { perRedoMs: r2(redo.n ? redo.ms / redo.n : 0), worstMs: r2(redo.worst), redos: redo.n }, seaRebakeWorstMs: r2(info.costs.seaWorst), lavaPaintWorstMs: r2(info.costs.lavaWorst),
          lavaCells: info.state.lava, cpuMs: info.cpuMs, frameCpu: cpuOf(r), baseline: cpuOf(b0), budgetGrew: grew,
        };
        console.log(key, JSON.stringify({ ...out[key], hitches: out[key].hitches.map((h) => h.ms) }));
      }
      allErrors.push(...errors);
      perf = await page.evaluate(() => window.__perf);
      await page.context().close();
    }
  }
  const wrong = printWrongGpuWarning(perf);
  const result = {
    step: STEP, date: new Date().toISOString(), gpu: perf.gpu, backend: perf.backend, canvas: perf.canvas, wrongGpu: wrong,
    scene: 'the 10b scene (400 units: village 0 with 120 incl. 80 warriors, 3 villages living, Emberthrowers on dummies) with Land Bridge, Level Ground, Sea\'s Hunger and Fire Mountain cast one after another near village 0, each watched at the closest and mid zoom, day and 21:00',
    views: out, errors: allErrors.slice(0, 10),
  };
  mkdirSync('docs/perf', { recursive: true });
  writeFileSync(`docs/perf/${STEP}.json`, JSON.stringify(result, null, 2));
  console.log(`wrote docs/perf/${STEP}.json`);
} finally {
  await browser?.close();
  preview.kill();
}
