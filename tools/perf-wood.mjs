// npm run perf:wood (step 9a): the wood scene. 400 units (100 Kin per village, living their village life), 40 of
// the player's Kin chopping and carrying (2 a tree on 20 trees at the forest edge nearest the woodpile), fast-
// forwarded until they cut, so trees fall while it records (about 10 within 10 s). Closest, mid and planet zoom, by
// day (15:30) and at 21:00. Frame and GPU times, the worst frame, the rules' CPU per tick (average and worst), the
// pathfinding's share (worst tick, ms and grid points) and the felling / order parts' CPU. Writes
// docs/perf/${STEP}.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, openGame, printWrongGpuWarning, startPreview } from './launch.mjs';

const STEP = process.env.STEP || 'step-09a';
const REC_MS = Number(process.env.REC_MS || 10000);
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
const r2 = (v) => (v === null || v === undefined || Number.isNaN(v) ? null : Math.round(v * 100) / 100);

const preview = await startPreview();
let browser;
try {
  ({ browser } = await launchBrowser());
  const { page, errors } = await openGame(browser, 'perf=1&standins=0&huts=60');
  await page.evaluate(() => {
    const g = window.__game;
    for (let v = 0; v < 4; v++) g.huts.issue({ kind: 'spawnKin', village: v, count: 100, wander: true });
  });
  await sleep(2000);
  const site = await page.evaluate(() => {
    const w = window.__game.wood;
    const pile = w.state().piles.find((p) => p.village === 0);
    const near = w.treesNear(pile.dir, 140).map(([t, d]) => ({ t, d, p: w.treePos(t) }));
    let best = near[0], bs = -1;
    for (const a of near) {
      const n = near.filter((b) => Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2]) < 12).length;
      const sc = n - a.d / 40;
      if (sc > bs) { bs = sc; best = a; }
    }
    const nb = Math.hypot(...best.p);
    const dir = best.p.map((x) => x / nb);
    return { pile, dir, trees: w.treesNear(dir, 110).map((t) => t[0]) };
  });
  const settle = async () => {
    for (let i = 0; i < 60 && (await page.evaluate(() => window.__game.terrainPending())) > 0; i++) await sleep(500);
    await sleep(1500);
  };
  /** 40 Kin (not carrying) walk to the forest edge first; then 2 a tree on 20 fresh trees there, so the trees fall
   *  while it records (the first log fells a tree, ~6 s of cutting). */
  const startChop = async () => {
    const ids = await page.evaluate(({ d }) => {
      const g = window.__game, w = g.wood;
      const ids = w.work().filter((u) => !u.log).map((u) => u.id).slice(0, 40);
      w.move(ids, d[0] * 200, d[1] * 200, d[2] * 200);
      return ids;
    }, { d: site.dir });
    for (let i = 0; i < 300; i++) {
      await page.evaluate(() => window.__game.wood.skip(10));
      const walking = await page.evaluate((ids) => window.__game.wood.work().filter((u) => ids.includes(u.id) && u.order === 1).length, ids);
      if (walking === 0) break;
    }
    const n = await page.evaluate(({ ids, trees }) => {
      const w = window.__game.wood;
      const busy = new Set(w.state().active.map((a) => a.t));
      const fresh = trees.filter((t) => !busy.has(t)).slice(0, 20);
      for (let k = 0; k < fresh.length; k++) w.chop(ids.slice(k * 2, k * 2 + 2), fresh[k]);
      return fresh.length;
    }, { ids, trees: site.trees });
    await page.evaluate(() => window.__game.wood.skip(20));
    return n;
  };
  // VIEWS=closest,mid / HOURS=21: a subset, merged into an existing result file (each in a fresh browser, short runs).
  const only = process.env.VIEWS ? process.env.VIEWS.split(',') : null;
  const VIEWS = [
    ['closest', 0],
    ['mid', 70],
    ['planet', 700],
  ].filter(([n]) => !only || only.includes(n));
  const HOURS = process.env.HOURS ? process.env.HOURS.split(',').map(Number) : [15.5, 21];
  const result = { step: STEP, date: new Date().toISOString(), scene: '400 Kin (100 a village, village life), 40 of village 0 chopping 20 trees and carrying, 60 Huts', views: {} };
  for (const hour of HOURS) {
    await page.evaluate((h) => window.__game.setTimeOfDay(h), hour);
    for (const [name, altitude] of VIEWS) {
      const key = `${name}-${hour === 21 ? 'night' : 'day'}`;
      await page.evaluate(({ d, altitude }) => window.__game.setView({ dir: d, altitude, heading: 200 }), { d: site.dir, altitude });
      await settle();
      const trees = await startChop();
      const before = await page.evaluate(() => window.__game.wood.state().active.filter((a) => a.state !== 0).length);
      const fellBefore = await page.evaluate(() => new Set(window.__game.wood.state().active.filter((a) => a.state === 1).map((a) => a.t)).size);
      await page.evaluate(() => { window.__game.kin.resetTimes(); window.__game.startRecording(); });
      await sleep(REC_MS);
      const r = await page.evaluate(() => window.__game.stopRecording());
      const st = await page.evaluate(() => {
        const g = window.__game;
        const b = (n) => window.__perf.budget.find((x) => x.name === n)?.measuredMs ?? null;
        return { kin: g.kin.stats(), wood: g.wood.state(), counts: g.wood.counts(0), paths: g.wood.paths(), felling: b('Felling'), orders: b('Orders'), units: b('Units'), trees: b('Trees') };
      });
      const fellAfter = st.wood.active.filter((a) => a.state === 1).length;
      const fs = [...r.frameMs].sort((a, b) => b - a);
      result.views[key] = {
        altitude,
        hour,
        avgFps: r2(1000 / mean(r.frameMs)),
        avgFrameMs: r2(mean(r.frameMs)),
        worstFrameMs: r2(fs[0]),
        framesOver20Ms: r.frameMs.filter((x) => x > 20).length,
        gpuMs: r2(mean(r.gpuMs)),
        treesOrdered: trees,
        treesFellWhileRecording: Math.max(0, fellAfter - fellBefore),
        treesDown: before,
        work: st.counts,
        rulesCpuMsPerTick: r2(st.kin.steerMs / Math.max(1, st.kin.steerTicks)),
        rulesWorstTickMs: r2(st.kin.steerWorstMs),
        pathCpuMsPerTick: r2(st.kin.pathMs / Math.max(1, st.kin.steerTicks)),
        pathWorstTickMs: r2(st.kin.pathWorstMs),
        pathWorstTickPoints: st.paths.worstTick,
        pathSearches: st.paths.searches,
        units: st.kin.count,
        cpuMs: { felling: r2(st.felling), orders: r2(st.orders), units: r2(st.units), trees: r2(st.trees) },
        drawCalls: Math.round(mean(r.drawCalls)),
        triangles: Math.round(mean(r.triangles)),
      };
      console.log(key, JSON.stringify(result.views[key]));
    }
  }
  const perf = await page.evaluate(() => window.__perf);
  Object.assign(result, { gpu: perf.gpu, backend: perf.backend, canvas: perf.canvas, errors: errors.filter((e) => !e.startsWith('warning')).slice(0, 10) });
  mkdirSync('docs/perf', { recursive: true });
  const out = `docs/perf/${STEP}.json`;
  if ((only || process.env.HOURS) && existsSync(out)) result.views = { ...JSON.parse(readFileSync(out, 'utf8')).views, ...result.views };
  writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
  console.log(`Saved ${out}`);
  printWrongGpuWarning(perf);
} finally {
  await browser?.close();
  preview.kill();
}
