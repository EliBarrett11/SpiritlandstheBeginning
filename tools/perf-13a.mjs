// npm run perf:13a (step 13a): the new people (MetaHuman Kin and the first three warriors). The 12b scene with 100
// warriors: 30 Shieldbearers, 30 Emberthrowers, 30 Truthsingers (the new people) and 5 Shades, 5 Wanderers (old models);
// 300 Kin (men and women), working and living. 20 Emberthrowers attack straw dummies. Closest, mid and planet zoom, by
// day and at night: frame and GPU times, the worst frame, frames over 20 ms, draw calls (the people's own and all).
// Writes docs/perf/${STEP}.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, openGame, printWrongGpuWarning, startPreview } from './launch.mjs';

const STEP = process.env.STEP || 'step-13a';
const REC_MS = Number(process.env.REC_MS || 8000);
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
const r2 = (v) => (v === null || v === undefined || Number.isNaN(v) ? null : Math.round(v * 100) / 100);

const preview = await startPreview();
let browser;
try {
  ({ browser } = await launchBrowser());
  // 12 own + 268 stand-ins in the other villages; 120 more Kin for the player: 400 (and the 4 Spiritcallers).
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
    // 100 warriors from the Kin furthest out: 30 of each new kind, 5 Shades, 5 Wanderers.
    const far = own.slice(-100).map((u) => u.id);
    const split = [[1, 0, 30], [2, 30, 60], [3, 60, 90], [4, 90, 95], [5, 95, 100]];
    for (const [r, a, b] of split) g.kin.issue({ kind: 'train', ids: far.slice(a, b), role: r });
    // Economy: 10 build 3 Hut plots, 10 chop.
    const near = own.slice(0, own.length - 100).map((u) => u.id);
    const plots = g.village.findPlots(0, 3, 7, 7);
    plots.forEach((p, s) => g.village.place(0, p, near.slice(s * 4, s * 4 + 4)));
    const trees = g.wood.treesNear(v0, 90).slice(0, 10);
    trees.forEach(([t], i) => g.wood.chop([near[12 + i]], t));
    return { warriors: far.length, plots: plots.length, choppers: trees.length, ember: far.slice(30, 50) };
  });
  await sleep(1500);
  // Step 12b: more work for the village's own list: 3 plots nobody is told to build, 2 Huts damaged twice.
  const extra = await page.evaluate(() => {
    const g = window.__game;
    const plots = g.village.findPlots(0, 3, 12, 7);
    plots.forEach((p) => g.village.place(0, p, []));
    const huts = g.village.state().huts.filter((h) => h.village === 0 && h.progress >= 1000).slice(0, 2);
    for (const h of huts) { g.village.damage(h.id); g.village.damage(h.id); }
    return { plots: plots.length, damaged: huts.length };
  });
  console.log('work', JSON.stringify(extra));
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

  // Steady views only: the camera at its height (it flies there) and the ground built, then 2 s more.
  const settle = async (alt) => {
    for (let i = 0; i < 60; i++) {
      const s = await page.evaluate(() => ({ p: window.__game.terrainPending(), a: window.__game.camera().altitude }));
      if (s.p === 0 && Math.abs(s.a - Math.max(alt, 10)) < Math.max(1, alt * 0.02)) break;
      await sleep(500);
    }
    await sleep(2000);
  };
  // The four lodges keep training: their lines topped up to 5 before each view.
  const topUp = () => page.evaluate(() => {
    for (const l of window.__game.village.war.lodges()) if (l.line.length < 5) window.__game.kin.issue({ kind: 'trainCall', lodge: l.id, count: 5 - l.line.length });
  });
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
    return { frameMs: r2(mean(r.frameMs)), worstMs: r2(Math.max(...r.frameMs)), gpuMs: r2(mean(r.gpuMs)), frames: r.frameMs.length, rules, hitches,
      mainMs: r.detail ? r2(mean(r.detail.filter(Boolean).map((d) => d.cpuMs))) : null, renderCpuMs: r.detail ? r2(mean(r.detail.filter(Boolean).map((d) => d.renderMs))) : null };
  };
  const unitsOff = async () => {
    await page.evaluate(() => window.__game.setEffects({ units: false }));
    await sleep(2000);
    await page.evaluate(() => window.__game.startRecording());
    await sleep(4000);
    const r = await page.evaluate(() => window.__game.stopRecording());
    await page.evaluate(() => window.__game.setEffects({ units: true }));
    return r2(mean(r.gpuMs));
  };
  // The closest zoom on the Emberthrowers at the dummies; mid and planet over the lodges.
  const VIEWS = [['closest', 0, 'dummies'], ['mid', 70, 'lodges'], ['planet', 700, 'lodges']];
  const out = {};
  for (const [when, hour] of [['day', 10], ['night', 21]]) {
    await page.evaluate((h) => window.__game.setClock(h, 0), hour);
    for (const [name, altitude, at] of VIEWS) {
      await page.evaluate(({ alt, at }) => {
        const g = window.__game;
        const ds = g.village.war.dummies();
        let dir = g.village.lodgeCentre();
        if (at === 'dummies' && ds.length) {
          const s = [0, 0, 0];
          for (const d of ds) d.p.forEach((x, k) => (s[k] += x));
          const n = Math.hypot(...s);
          dir = s.map((x) => x / n);
        }
        g.setView({ dir, altitude: alt, heading: 30 });
      }, { alt: altitude, at });
      await topUp();
      await settle(altitude);
      const r = await record();
      const off = await unitsOff();
      const info = await page.evaluate(() => {
        const g = window.__game;
        const b = window.__perf.budget;
        const pick = (n) => b.find((x) => x.name === n)?.measuredMs ?? null;
        const ls = g.village.war.lodges();
        return {
          counts: g.village.war.counts(), units: g.kin.stats().count, lines: ls.map((l) => l.line.length), training: ls.filter((l) => l.left > 0).length, made: ls.reduce((s, l) => s + l.made, 0),
          war: g.village.war.stats(), kinStats: g.kin.stats(), people: g.kin.people(), drawCalls: window.__perf.drawCalls, triangles: window.__perf.triangles, shadowDraws: window.__perf.shadowDraws, shadowTriangles: window.__perf.shadowTriangles,
          peopleMs: { crowd: pick('people-crowd'), near: pick('people-near'), props: pick('people-props') }, work: (({ sites, ...w }) => ({ ...w, sites: sites.length }))(g.village.work()),
          cpuMs: { units: pick('Units'), fire: pick('Fire'), dummies: pick('Dummies'), rules: pick('Game rules and interface'), portrait: pick('Portrait'), buildings: pick('Buildings') },
        };
      });
      const key = `${when}-${name}`;
      out[key] = {
        hour, altitude, avgFps: r2(1000 / r.frameMs), avgFrameMs: r.frameMs, worstFrameMs: r.worstMs, gpuMs: r.gpuMs, unitsOffGpuMs: off,
        kinWarriorGpuMs: r.gpuMs !== null && off !== null ? r2(r.gpuMs - off) : null, frames: r.frames,
        rulesTickAvgMs: r2(r.rules.avg), rulesTickWorstMs: r2(r.rules.worst), ticks: r.rules.n,
        framesOver20Ms: r.hitches.length, mainMs: r.mainMs, renderCpuMs: r.renderCpuMs, hitches: r.hitches.slice(0, 5), ...info,
      };
      console.log(key, JSON.stringify({ ...out[key], kinStats: undefined, hitches: out[key].hitches.map((h) => h.ms) }));
    }
  }
  const perf = await page.evaluate(() => window.__perf);
  const wrong = printWrongGpuWarning(perf);
  const result = {
    step: STEP, date: new Date().toISOString(), gpu: perf.gpu, backend: perf.backend, canvas: perf.canvas, wrongGpu: wrong,
    scene: '13a: the 12b scene with the new people. 400 units: village 0 with 120 (100 warriors: 30 Shieldbearers, 30 Emberthrowers, 30 Truthsingers, 5 Shades, 5 Wanderers; 20 Kin building, chopping, living), 3 villages living (280 Kin); 20 Emberthrowers attacking 6 straw dummies (fireballs)',
    views: out, errors: errors.slice(0, 10),
  };
  mkdirSync('docs/perf', { recursive: true });
  writeFileSync(`docs/perf/${STEP}.json`, JSON.stringify(result, null, 2));
  console.log(`wrote docs/perf/${STEP}.json`);
} finally {
  await browser?.close();
  preview.kill();
}
