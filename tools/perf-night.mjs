// npm run perf:night (step 8): the firelit night test scene. 400 units (the 7e mix: 100 Kin per village, 30 of
// them trained, 10 Emberthrowers with fire in hand), four villages with their Campfires and Spirit Circles and 60
// Huts, 21:00, every fire lit, the evening routine running. At the closest, mid and planet zoom: frame and GPU
// times, and what each step-8 part costs on the GPU (the part off against on): fire light, the campfire's shadow,
// the effects (flames, sparks, smoke, motes, glows), the mist; Kin + warriors (units hidden). Then flights from the
// village to space and back. Writes docs/perf/${STEP}.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, openGame, printWrongGpuWarning, startPreview } from './launch.mjs';

const STEP = process.env.STEP || 'step-08';
const AB_MS = Number(process.env.AB_MS || 6000);
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
const r2 = (v) => (v === null || v === undefined || Number.isNaN(v) ? null : Math.round(v * 100) / 100);

const preview = await startPreview();
let browser;
try {
  const launched = await launchBrowser();
  browser = launched.browser;
  const { page, errors } = await openGame(browser, 'perf=1&standins=0&huts=60&time=21&callers=4');
  await page.evaluate(() => {
    const g = window.__game;
    for (let v = 0; v < 4; v++) g.huts.issue({ kind: 'spawnKin', village: v, count: 100, wander: true });
  });
  await sleep(1500);
  await page.evaluate(() => {
    const g = window.__game;
    // The 7e mix: the 120 nearest village 0's centre trained (25 of each role, 20 Wanderers).
    const v0 = g.villages[0];
    const ids = g.kin.units().map((u) => ({ id: u.id, d: Math.hypot(...u.p.map((x, k) => x / Math.hypot(...u.p) - v0[k])) })).sort((a, b) => a.d - b.d).map((u) => u.id);
    const byRole = [[], [], [], [], []];
    ids.slice(0, 125).forEach((id, k) => byRole[k % 5].push(id));
    byRole[4] = byRole[4].slice(0, 20);
    byRole.forEach((r, k) => g.kin.train(r, k + 1));
    window.__embers = byRole[1];
  });
  await sleep(1000);
  // Only 10 Emberthrowers keep fire in hand.
  await page.evaluate(() => window.__embers.slice(10).forEach((id) => window.__game.kin.roleAct(id, 'flame')));
  console.log('Letting the evening settle (25 s)...');
  await sleep(25000);

  const settle = async () => {
    for (let i = 0; i < 40 && (await page.evaluate(() => window.__game.terrainPending())) > 0; i++) await sleep(500);
    await sleep(2000);
  };
  const record = async (ms = AB_MS) => {
    await page.evaluate(() => window.__game.startRecording());
    await sleep(ms);
    const r = await page.evaluate(() => window.__game.stopRecording());
    return { frameMs: r2(mean(r.frameMs)), worstMs: r2(Math.max(...r.frameMs)), gpuMs: r2(mean(r.gpuMs)), frames: r.frameMs.length };
  };
  const withFx = async (fx) => {
    await page.evaluate((f) => window.__game.setEffects(f), fx);
    await sleep(1500);
    const r = await record();
    await page.evaluate((f) => window.__game.setEffects(Object.fromEntries(Object.keys(f).map((k) => [k, true]))), fx);
    return r;
  };
  const VIEWS = [
    ['closest', 0],
    ['mid', 70],
    ['planet', 700],
  ];
  const views = {};
  // FLIGHT_ONLY=1: skip the views (for checking the flight's hitches quickly).
  for (const [name, altitude] of process.env.FLIGHT_ONLY ? [] : VIEWS) {
    await page.evaluate((alt) => {
      const g = window.__game;
      const h = g.huts.list().find((x) => x.type === 1);
      const R = 200;
      const up = h.dir, z = h.fwd;
      const p = up.map((c, k) => c + (z[k] * 6) / R);
      const n = Math.hypot(...p);
      g.setView({ dir: p.map((v) => v / n), toward: up, altitude: alt });
    }, altitude);
    await settle();
    const on = await record(10000);
    const stats = await page.evaluate(() => ({ fl: window.__game.night.fireLights(), fx: window.__game.night.fx(), kin: window.__game.kin.stats(), budget: window.__perf.budget }));
    const noLight = await withFx({ fireLight: false });
    const noShadow = await withFx({ fireShadow: false });
    const noFx = await withFx({ campfire: false });
    const noMist = await withFx({ mist: false });
    const noUnits = await withFx({ units: false, callers: false });
    const d = (x) => (on.gpuMs !== null && x.gpuMs !== null ? r2(on.gpuMs - x.gpuMs) : null);
    const pick = (n) => stats.budget.find((b) => b.name === n)?.measuredMs ?? null;
    views[name] = {
      altitude,
      avgFps: r2(1000 / on.frameMs),
      avgFrameMs: on.frameMs,
      worstFrameMs: on.worstMs,
      gpuMs: on.gpuMs,
      fireLightGpuMs: d(noLight),
      fireShadowGpuMs: d(noShadow),
      effectsGpuMs: d(noFx),
      mistGpuMs: d(noMist),
      kinWarriorsGpuMs: d(noUnits),
      lightsUsed: stats.fl.used,
      lightCandidates: stats.fl.candidates,
      shadowOn: stats.fl.shadow,
      fx: stats.fx,
      kin: stats.kin,
      cpuMs: { fireLight: r2(pick('Fire light')), effects: r2(pick('Effects')), mist: r2(pick('Mist')), buildings: r2(pick('Buildings')), units: r2(pick('Units')) },
    };
    console.log(name, JSON.stringify(views[name]));
  }

  // Flights at night: village to space and back (the zoom eases), twice, with a slow pan.
  const ff = [];
  const hitches = [];
  for (let pass = 0; pass < Number(process.env.FLIGHTS || 2); pass++) {
    await page.evaluate((p) => {
      const g = window.__game;
      g.setView({ dir: g.villages[p % 4], altitude: 0, heading: 200 });
    }, pass);
    await settle();
    await page.evaluate(() => {
      window.__game.startRecording();
      window.__game.autopilot({ screensPerSecond: 0.25, turnPerSecond: 0.05 });
      window.__game.zoomTo(1500);
    });
    await sleep(9000);
    await page.evaluate(() => window.__game.zoomTo(0));
    await sleep(9000);
    const r = await page.evaluate(() => {
      window.__game.autopilot(null);
      return window.__game.stopRecording();
    });
    // Each frame over 20 ms, with what the game did in it and the frame before (as perf.mjs reports it).
    for (let i = 0; i < r.frameMs.length; i++) {
      if (r.frameMs[i] <= 20) continue;
      const round = (x) => x && Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === 'number' ? r2(v) : v]));
      hitches.push({ pass, frame: i, ms: r2(r.frameMs[i]), gpuNear: r.gpuMs.slice(Math.max(0, i - 3), i + 1).map(r2), before: round(r.detail?.[i - 1]), during: round(r.detail?.[i]) });
    }
    ff.push(...r.frameMs);
  }
  const fs = [...ff].sort((a, b) => b - a);
  const flight = {
    frames: ff.length,
    avgFps: r2(1000 / mean(ff)),
    low1Fps: r2(1000 / mean(fs.slice(0, Math.max(1, Math.floor(ff.length / 100))))),
    worstFrameMs: r2(fs[0]),
    framesOver20Ms: ff.filter((v) => v > 20).length,
    hitches,
  };
  console.log('flight', JSON.stringify({ ...flight, hitches: undefined }));
  for (const h of hitches) console.log('hitch', JSON.stringify(h));
  const perf = await page.evaluate(() => window.__perf);
  const result = { step: STEP, date: new Date().toISOString(), gpu: perf.gpu, backend: perf.backend, canvas: perf.canvas, scene: '400 units (7e mix), 4 villages, 60 Huts, 21:00, all fires lit', views, flight, errors: errors.slice(0, 10) };
  mkdirSync('docs/perf', { recursive: true });
  const out = `docs/perf/${STEP}.json`;
  writeFileSync(out, JSON.stringify(result, null, 2));
  console.log(`Saved ${out}`);
  printWrongGpuWarning(perf);
} finally {
  await browser?.close();
  preview.kill();
}
