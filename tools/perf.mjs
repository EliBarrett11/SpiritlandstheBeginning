// npm run perf: 5 s warm-up, 30 s recording, 400 stand-ins, overlay on, 2560 x 1440.
// Then a scripted flight across the planet at several zooms: "worst frame while flying".
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, openGame, printWrongGpuWarning, startPreview, VIEWPORT } from './launch.mjs';

const STEP = process.env.STEP || 'step-00';
const WARMUP_MS = Number(process.env.WARMUP_MS || 5000);
const RECORD_MS = Number(process.env.RECORD_MS || 30000);

const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
const r2 = (v) => (v === null || v === undefined ? null : Math.round(v * 100) / 100);

const preview = await startPreview();
let browser;
try {
  const launched = await launchBrowser();
  browser = launched.browser;
  const { page, errors } = await openGame(browser, `perf=1&standins=400${process.env.QUERY ? `&${process.env.QUERY}` : ''}`);
  console.log(`Warming up ${WARMUP_MS / 1000} s...`);
  await sleep(WARMUP_MS);
  await page.evaluate(() => window.__game.startRecording());
  console.log(`Recording ${RECORD_MS / 1000} s...`);
  await sleep(RECORD_MS);
  const rec = await page.evaluate(() => window.__game.stopRecording());
  const perf = await page.evaluate(() => window.__perf);

  // What the ground textures cost: the same view with untextured ground (each material's average colour).
  const AB_MS = Number(process.env.AB_MS || 8000);
  const abRecord = async (textured) => {
    await page.evaluate((t) => window.__game.setGroundTextures(t), textured);
    await sleep(2500); // let a first-use shader compile pass
    await page.evaluate(() => window.__game.startRecording());
    await sleep(AB_MS);
    const r = await page.evaluate(() => window.__game.stopRecording());
    return { frameMs: r2(mean(r.frameMs)), gpuMs: r2(mean(r.gpuMs)) };
  };
  const plain = await abRecord(false);
  const textured = await abRecord(true);
  const textureCost = {
    texturedFrameMs: textured.frameMs,
    untexturedFrameMs: plain.frameMs,
    texturedGpuMs: textured.gpuMs,
    untexturedGpuMs: plain.gpuMs,
    gpuMsForTextures: textured.gpuMs !== null && plain.gpuMs !== null ? r2(textured.gpuMs - plain.gpuMs) : null,
  };

  // What sky and light cost on the GPU (step 3): everything on, then shadows off, then the effects off as well.
  const fxRecord = async (fx) => {
    await page.evaluate((f) => window.__game.setEffects(f), fx);
    await sleep(2500);
    await page.evaluate(() => window.__game.startRecording());
    await sleep(AB_MS);
    const r = await page.evaluate(() => window.__game.stopRecording());
    return r2(mean(r.gpuMs));
  };
  const allOn = await fxRecord({ shadows: true, ao: true, bloom: true, grade: true, haze: true });
  const noShadows = await fxRecord({ shadows: false });
  const noEffects = await fxRecord({ ao: false, bloom: false, grade: false, haze: false });
  await page.evaluate(() => window.__game.setEffects({ shadows: true, ao: true, bloom: true, grade: true, haze: true }));
  const fxCost = {
    allOnGpuMs: allOn,
    shadowsGpuMs: allOn !== null && noShadows !== null ? r2(allOn - noShadows) : null,
    effectsGpuMs: noShadows !== null && noEffects !== null ? r2(noShadows - noEffects) : null,
  };

  // What the sea costs on the GPU (step 4): over a coast at about 40 m, sea on against sea off.
  await page.evaluate(() => {
    const g = window.__game;
    const l = g.landmarks();
    g.setView({ dir: l.cliffSea, altitude: 40, toward: l.cliff });
  });
  for (let i = 0; i < 40 && (await page.evaluate(() => window.__game.terrainPending())) > 0; i++) await sleep(500);
  const seaOn = await fxRecord({ sea: true });
  const seaOff = await fxRecord({ sea: false });
  await page.evaluate(() => window.__game.setEffects({ sea: true }));
  const seaCost = { seaOnGpuMs: seaOn, seaOffGpuMs: seaOff, seaGpuMs: seaOn !== null && seaOff !== null ? r2(seaOn - seaOff) : null };

  // What the trees cost on the GPU (step 5a): at a forest edge close up, 300 m over a forest and at planet zoom,
  // trees on, trees on without their shadows, and trees off.
  const treeViews = [
    ['close', () => { const g = window.__game; const s = g.trees.findSpot('edge', g.villages[0]); g.setView({ dir: s.stand, altitude: 10, toward: s.tree }); }],
    ['mid', () => { const g = window.__game; g.setView({ dir: g.groundSpots().forest, altitude: 300, heading: 30 }); }],
    ['planet', () => { const g = window.__game; g.setView({ dir: g.villages[0], altitude: 1e9, heading: 0 }); }],
  ];
  const treeCost = {};
  for (const [name, fn] of treeViews) {
    await page.evaluate(fn);
    for (let i = 0; i < 40 && (await page.evaluate(() => window.__game.terrainPending())) > 0; i++) await sleep(500);
    const on = await fxRecord({ trees: true, treeShadows: true });
    const counts = await page.evaluate(() => ({ p: window.__perf, d: window.__game.trees.drawn() }));
    const noShadow = await fxRecord({ treeShadows: false });
    const off = await fxRecord({ trees: false });
    await page.evaluate(() => window.__game.setEffects({ trees: true, treeShadows: true }));
    treeCost[name] = {
      allOnGpuMs: on,
      treesGpuMs: on !== null && off !== null ? r2(on - off) : null,
      treeShadowsGpuMs: on !== null && noShadow !== null ? r2(on - noShadow) : null,
      nearTrees: counts.d.near,
      midTrees: counts.d.mid,
      drawCalls: counts.p.drawCalls,
      triangles: counts.p.triangles,
      shadowDrawCalls: counts.p.shadowDraws,
      shadowTriangles: counts.p.shadowTriangles,
    };
  }

  // What the step 5b parts cost on the GPU: a meadow at the closest zoom, a cliff coast at 70 m and the village at
  // 300 m; everything on, then grass, plants, rocks and cliffs off one at a time (each back on after).
  const groundViews = [
    ['meadow', () => { const g = window.__game; g.setView({ dir: g.groundSpots().grass ?? g.villages[0], altitude: 0, heading: 250 }); }],
    ['cliff', () => { const g = window.__game; const l = g.landmarks(); g.setView({ dir: l.cliffSea, altitude: 70, toward: l.cliff }); }],
    ['mid', () => { const g = window.__game; g.setView({ dir: g.villages[0], altitude: 300, toward: g.landmarks().village0Sea }); }],
  ];
  const groundCost = {};
  for (const [name, fn] of groundViews) {
    await page.evaluate(fn);
    for (let i = 0; i < 40 && (await page.evaluate(() => window.__game.terrainPending())) > 0; i++) await sleep(500);
    const on = await fxRecord({ grass: true, plants: true, rocks: true, cliffs: true });
    const counts = await page.evaluate(() => window.__game.ground.counts());
    const cost = {};
    for (const part of ['grass', 'plants', 'rocks', 'cliffs']) {
      const off = await fxRecord({ [part]: false });
      await page.evaluate((k) => window.__game.setEffects({ [k]: true }), part);
      cost[`${part}GpuMs`] = on !== null && off !== null ? r2(on - off) : null;
    }
    groundCost[name] = { allOnGpuMs: on, ...cost, counts };
  }

  // What the Huts cost on the GPU (step 6b): 60 Huts spawned round village 0 (400 stand-ins still on), seen close
  // (25 m), at mid zoom (70 m) and far (250 m); buildings on against off. The flight below also flies over them.
  await page.evaluate(() => window.__game.huts.spawn(60));
  const hutViews = [
    ['close', () => { const g = window.__game; g.setView({ dir: g.villages[0], altitude: 25, heading: 250 }); }],
    ['mid', () => { const g = window.__game; g.setView({ dir: g.villages[0], altitude: 70, heading: 250 }); }],
    ['far', () => { const g = window.__game; g.setView({ dir: g.villages[0], altitude: 250, heading: 250 }); }],
  ];
  const hutCost = {};
  for (const [name, fn] of hutViews) {
    await page.evaluate(fn);
    for (let i = 0; i < 40 && (await page.evaluate(() => window.__game.terrainPending())) > 0; i++) await sleep(500);
    const on = await fxRecord({ buildings: true });
    const counts = await page.evaluate(() => ({ p: window.__perf, h: window.__game.huts.stats() }));
    const off = await fxRecord({ buildings: false });
    await page.evaluate(() => window.__game.setEffects({ buildings: true }));
    hutCost[name] = {
      allOnGpuMs: on,
      hutsGpuMs: on !== null && off !== null ? r2(on - off) : null,
      huts: counts.h.huts,
      hutInstances: counts.h.instances,
      hutDraws: counts.h.draws,
      hutTriangles: counts.h.triangles,
      smokePuffs: counts.h.smoke,
      drawCalls: counts.p.drawCalls,
      triangles: counts.p.triangles,
      shadowDrawCalls: counts.p.shadowDraws,
      shadowTriangles: counts.p.shadowTriangles,
    };
  }

  // What the Kin cost (step 7b): the 400 wandering Kin (they replace the stand-ins) round village 0, with the 60 Huts,
  // at the closest zoom over them, at mid zoom (70 m) and at planet zoom; Kin on against off. Also people per
  // detail level, draws, triangles, the CPU time of the animation (per frame) and of the steering (per 10 Hz tick),
  // and the worst frame while each view records.
  const kinViews = [
    ['close', () => { const g = window.__game; g.setView({ dir: g.standInDir(0), altitude: 0, heading: 250 }); }],
    // Step 7b2: village life spreads the Kin over the whole village (Kin 0 can be at its edge, with few people near):
    // this is the close view over the village centre, where talk groups gather (the most Kin at the close level).
    ['crowd', () => { const g = window.__game; g.setView({ dir: g.villages[0], altitude: 0, heading: 250 }); }],
    ['mid', () => { const g = window.__game; g.setView({ dir: g.villages[0], altitude: 70, heading: 250 }); }],
    ['planet', () => { const g = window.__game; g.setView({ dir: g.villages[0], altitude: 1e9, heading: 0 }); }],
  ];
  // Step 7c: the 400 Kin at work: groups of 25 (nearest the village first) chop, build, level, pray, dance, fight
  // and flee; the rest live their village life. The 'mixed' views also throw a blast at the village centre every
  // 4 s while they record (about 20 ragdolls at once at the close view).
  const startMixed = () => {
    const g = window.__game, k = g.kin, v0 = g.villages[0];
    const list = k.list().map((u, i) => ({ id: u.id, d: g.standInDir(i) }));
    list.sort((a, b) => (b.d[0] * v0[0] + b.d[1] * v0[1] + b.d[2] * v0[2]) - (a.d[0] * v0[0] + a.d[1] * v0[1] + a.d[2] * v0[2]));
    // Leave the 40 nearest the centre to village life (they get blasted); groups of 25 beyond them work.
    const keys = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit7', 'Digit1', 'Digit2', 'Digit3', 'Digit5', 'Digit7'];
    keys.forEach((key, n) => {
      k.select(list.slice(40 + n * 25, 65 + n * 25).map((u) => u.id));
      k.actKey(key);
    });
    k.select([]);
  };
  const blasting = (on) => {
    const g = window.__game;
    clearInterval(window.__blastT);
    if (!on) return;
    const v = g.villages[0].map((x) => x * 200);
    const hit = () => g.kin.blastAt(v[0], v[1], v[2]);
    hit();
    window.__blastT = setInterval(hit, 4000);
  };
  kinViews.push(
    ['mixed-close', () => { const g = window.__game; g.setView({ dir: g.villages[0], altitude: 0, heading: 250 }); }],
    ['mixed-mid', () => { const g = window.__game; g.setView({ dir: g.villages[0], altitude: 70, heading: 250 }); }],
  );
  const kinCost = {};
  for (const [name, fn] of kinViews) {
    if (name === 'mixed-close') {
      await page.evaluate(startMixed);
      await sleep(20000);
    }
    await page.evaluate(fn);
    for (let i = 0; i < 40 && (await page.evaluate(() => window.__game.terrainPending())) > 0; i++) await sleep(500);
    await page.evaluate(() => window.__game.setEffects({ units: true }));
    await sleep(2500);
    if (name.startsWith('mixed')) await page.evaluate(blasting, true);
    await page.evaluate(() => { window.__game.kin.resetTimes(); window.__game.startRecording(); });
    // Step 7c: the most ragdolls seen while recording.
    let ragdolls = 0;
    for (let t = 0; t < AB_MS; t += 500) {
      await sleep(500);
      ragdolls = Math.max(ragdolls, await page.evaluate(() => window.__game.kin.stats().ragdolls));
    }
    const r = await page.evaluate(() => window.__game.stopRecording());
    const k = await page.evaluate(() => ({ s: window.__game.kin.stats(), b: window.__perf.budget.find((x) => x.name === 'Units') }));
    await page.evaluate(blasting, false);
    const off = await fxRecord({ units: false });
    await page.evaluate(() => window.__game.setEffects({ units: true }));
    const on = r2(mean(r.gpuMs));
    kinCost[name] = {
      allOnGpuMs: on,
      kinGpuMs: on !== null && off !== null ? r2(on - off) : null,
      worstFrameMs: r2(Math.max(...r.frameMs)),
      avgFrameMs: r2(mean(r.frameMs)),
      kin: k.s.count,
      closeIk: k.s.posed,
      close: k.s.close,
      mid: k.s.mid,
      far: k.s.far,
      standIns: k.s.standIns,
      kinDraws: k.s.draws,
      kinTriangles: k.s.triangles,
      animCpuMsPerFrame: r2(k.s.animMs / Math.max(1, r.frameMs.length)),
      steerCpuMsPerTick: r2(k.s.steerMs / Math.max(1, k.s.steerTicks)),
      unitsBudgetMs: r2(k.b?.measuredMs),
      ragdollsMax: ragdolls,
      poseIkCpuMs: r2(k.s.poseMs),
      ragdollCpuMs: r2(k.s.ragdollMs),
      fxCpuMs: r2(k.s.fxMs),
      drawCalls: Math.round(mean(r.drawCalls)),
      triangles: Math.round(mean(r.triangles)),
    };
  }

  // Step 7d: four Spiritcallers casting big (every 3.6 s, at the village centre) among the 400 working Kin, the camera
  // close over them and at mid zoom. Her cost: GPU with her meshes hidden against shown (the spirit lights stay: the
  // light count never changes), and the CPU of her posing and of the spirit light.
  const callerCost = {};
  {
    await page.evaluate(() => window.__game.caller.spawnAt(0, 3));
    await sleep(1500);
    const ids = await page.evaluate(() => {
      const g = window.__game, v0 = g.villages[0];
      const near = g.caller.list().map((c) => ({ c, d: Math.hypot(...c.p.map((x, k) => x / Math.hypot(...c.p) - v0[k])) })).sort((a, b) => a.d - b.d).slice(0, 4);
      near.forEach((n, k) => g.caller.tribe(n.c.id, k));
      return near.map((n) => n.c.id);
    });
    const cast = (ids) => {
      const g = window.__game;
      clearInterval(window.__castT);
      if (!ids) return;
      const go = () => { const v = g.villages[0].map((x) => x * 200); ids.forEach((id, k) => setTimeout(() => g.caller.play(id, 'cast-big', v[0], v[1], v[2]), k * 300)); };
      go();
      window.__castT = setInterval(go, 3600);
    };
    for (const [name, alt] of [['callers-big-close', 6], ['callers-big-mid', 70]]) {
      await page.evaluate(({ id, alt }) => { const g = window.__game, inf = g.caller.info(id); g.setView({ dir: inf.dir, altitude: alt, heading: 250 }); }, { id: ids[0], alt });
      for (let i = 0; i < 40 && (await page.evaluate(() => window.__game.terrainPending())) > 0; i++) await sleep(500);
      await page.evaluate(() => window.__game.setEffects({ units: true, callers: true }));
      await page.evaluate(cast, ids);
      await sleep(2500);
      await page.evaluate(() => window.__game.startRecording());
      let lightsOn = 0, particles = 0;
      for (let t = 0; t < AB_MS; t += 500) {
        await sleep(500);
        const st = await page.evaluate(() => window.__game.caller.stats());
        lightsOn = Math.max(lightsOn, st.lightsOn);
        particles = Math.max(particles, st.particles);
      }
      const r = await page.evaluate(() => window.__game.stopRecording());
      const b = await page.evaluate(() => ({ s: window.__game.caller.stats(), c: window.__perf.budget.find((x) => x.name === 'Spiritcaller'), l: window.__perf.budget.find((x) => x.name === 'Spirit light') }));
      const off = await fxRecord({ callers: false });
      await page.evaluate(() => window.__game.setEffects({ callers: true }));
      await page.evaluate(cast, null);
      const on = r2(mean(r.gpuMs));
      callerCost[name] = {
        allOnGpuMs: on,
        callerGpuMs: on !== null && off !== null ? r2(on - off) : null,
        worstFrameMs: r2(Math.max(...r.frameMs)),
        avgFrameMs: r2(mean(r.frameMs)),
        fps: r2(1000 / mean(r.frameMs)),
        framesOver20ms: r.frameMs.filter((x) => x > 20).length,
        callersDrawnClose: b.s.drawn,
        callersFar: b.s.far,
        callerTriangles: b.s.triangles,
        lightsOnMax: lightsOn,
        particlesMax: particles,
        callerCpuMs: r2(b.c?.measuredMs),
        spiritLightCpuMs: r2(b.l?.measuredMs),
      };
      console.log(name, JSON.stringify(callerCost[name]));
    }
  }

  // Step 7e: 400 mixed units: of the 400 Kin, the 120 nearest village 0's centre trained (25 Shieldbearers, 25
  // Emberthrowers, 25 Truthsingers, 25 Shades, 20 Wanderers); 10 Emberthrowers with fire in hand, about 5 fireballs
  // in the air (one thrown every 0.2 s, ~1 s flights). Kin + warrior GPU: everything against units hidden (the fire
  // is in the units' group: hidden with them); fire GPU: fire shown against hidden; fire CPU from the budget.
  const warriorCost = {};
  {
    const embers = await page.evaluate(() => {
      const g = window.__game, v0 = g.villages[0];
      const us = g.kin.units().map((u) => ({ id: u.id, d: Math.hypot(...u.p.map((x, k) => x / Math.hypot(...u.p) - v0[k])) })).sort((a, b) => a.d - b.d);
      const ids = us.map((u) => u.id);
      const pick = (from, n) => ids.slice(from, from + n);
      // Spread the roles through the nearest 120 (every fifth to each role), so each is seen at every distance.
      const near = ids.slice(0, 125);
      const byRole = [[], [], [], [], []];
      near.forEach((id, k) => byRole[k % 5].push(id));
      byRole[4] = byRole[4].slice(0, 20);
      byRole.forEach((r, k) => g.kin.train(r, k + 1));
      void pick;
      window.__byRole = byRole;
      return byRole[1];
    });
    await sleep(800);
    // Only 10 Emberthrowers keep fire in hand.
    await page.evaluate((em) => em.slice(10).forEach((id) => window.__game.kin.roleAct(id, 'flame')), embers);
    const throwing = (ids) => {
      const g = window.__game;
      clearInterval(window.__throwT);
      if (!ids) return;
      let k = 0;
      window.__throwT = setInterval(() => {
        const id = ids[k++ % ids.length];
        const p = g.kin.person(id);
        if (p) g.kin.roleAct(id, 'throw', p.feet.map((x, j) => x + p.head[j] * 12));
      }, 200);
    };
    const roles = await page.evaluate(() => { const c = [0, 0, 0, 0, 0, 0]; for (const u of window.__game.kin.units()) c[u.role]++; return c; });
    for (const [name, alt] of [['warriors-close', 6], ['warriors-mid', 70]]) {
      await page.evaluate(({ id, alt }) => { const g = window.__game, p = g.kin.person(id); const n = Math.hypot(...p.feet); g.setView({ dir: p.feet.map((x) => x / n), altitude: alt, heading: 250 }); }, { id: embers[0], alt });
      for (let i = 0; i < 40 && (await page.evaluate(() => window.__game.terrainPending())) > 0; i++) await sleep(500);
      await page.evaluate(() => window.__game.setEffects({ units: true }));
      await page.evaluate(throwing, embers.slice(0, 10));
      await sleep(2500);
      await page.evaluate(() => { window.__game.kin.resetTimes(); window.__game.startRecording(); });
      let fireballs = 0, particles = 0;
      for (let t = 0; t < AB_MS; t += 500) {
        await sleep(500);
        const f = await page.evaluate(() => window.__game.kin.fire());
        fireballs = Math.max(fireballs, f.fireballs);
        particles = Math.max(particles, f.particles);
      }
      const r = await page.evaluate(() => window.__game.stopRecording());
      const b = await page.evaluate(() => ({ s: window.__game.kin.stats(), f: window.__perf.budget.find((x) => x.name === 'Fire'), u: window.__perf.budget.find((x) => x.name === 'Units') }));
      await page.evaluate(() => window.__game.kin.showFire(false));
      await sleep(2500);
      await page.evaluate(() => window.__game.startRecording());
      await sleep(AB_MS);
      const nf = await page.evaluate(() => window.__game.stopRecording());
      await page.evaluate(() => window.__game.kin.showFire(true));
      const off = await fxRecord({ units: false });
      await page.evaluate(() => window.__game.setEffects({ units: true }));
      await page.evaluate(throwing, null);
      // The same moment and view with the 120 untrained (plain Kin, no fire): what the warriors themselves add.
      await page.evaluate(() => window.__byRole.forEach((r) => window.__game.kin.train(r, 0)));
      await sleep(2500);
      await page.evaluate(() => window.__game.startRecording());
      await sleep(AB_MS);
      const plain = await page.evaluate(() => window.__game.stopRecording());
      await page.evaluate(() => window.__byRole.forEach((r, k) => window.__game.kin.train(r, k + 1)));
      await sleep(800);
      await page.evaluate((em) => em.slice(10).forEach((id) => window.__game.kin.roleAct(id, 'flame')), embers);
      const on = r2(mean(r.gpuMs));
      warriorCost[name] = {
        plainKinGpuMs: off !== null ? r2(mean(plain.gpuMs) - off) : null,
        warriorsAddGpuMs: r2(on - mean(plain.gpuMs)),
        allOnGpuMs: on,
        kinAndWarriorGpuMs: on !== null && off !== null ? r2(on - off) : null,
        fireGpuMs: on !== null ? r2(on - mean(nf.gpuMs)) : null,
        fireCpuMs: r2(b.f?.measuredMs),
        unitsCpuMs: r2(b.u?.measuredMs),
        worstFrameMs: r2(Math.max(...r.frameMs)),
        avgFrameMs: r2(mean(r.frameMs)),
        fps: r2(1000 / mean(r.frameMs)),
        framesOver20ms: r.frameMs.filter((x) => x > 20).length,
        roles,
        fireballsMax: fireballs,
        fireParticlesMax: particles,
        kinTriangles: b.s.triangles,
        kinDraws: b.s.draws,
      };
      console.log(name, JSON.stringify(warriorCost[name]));
    }
  }

  // Scripted flight: forward at a brisk pan speed with a gentle turn, through five zoom levels.
  const FLIGHT = [
    { altitude: 10, seconds: 8 },
    { altitude: 120, seconds: 8 },
    { altitude: 400, seconds: 8 },
    { altitude: 1500, seconds: 6 },
    { altitude: 40, seconds: 8 },
  ];
  const scale = Number(process.env.FLIGHT_SCALE || 1); // stretch the legs on slow (software) GPUs
  // Several passes, each over new ground (the autopilot keeps going), since a rare hitch may not show in one.
  const PASSES = Number(process.env.FLIGHTS || 3);
  const passSeconds = FLIGHT.reduce((a, l) => a + l.seconds * scale, 0);
  console.log(`Flying ${PASSES} x ${passSeconds} s...`);
  const ff = [];
  const fGpu = [];
  const fDraws = [];
  const fTris = [];
  const passWorst = [];
  const hitches = [];
  for (let pass = 0; pass < PASSES; pass++) {
    await page.evaluate(() => {
      window.__game.zoomTo(10);
      window.__game.startRecording();
      window.__game.autopilot({ screensPerSecond: 0.5, turnPerSecond: 0.08 });
    });
    for (const leg of FLIGHT) {
      await page.evaluate((a) => window.__game.zoomTo(a), leg.altitude);
      await sleep(leg.seconds * 1000 * scale);
    }
    const r = await page.evaluate(() => {
      window.__game.autopilot(null);
      return window.__game.stopRecording();
    });
    passWorst.push(r2(Math.max(...r.frameMs)));
    // Hitch report: for each frame over 20 ms, what the game did in that frame and the one before it.
    // (A frame's time is measured when it starts, so the work behind a long gap is usually in the frame before.)
    const d = r.detail;
    const round = (x) => x && Object.fromEntries(Object.entries(x).map(([k, v]) => [k, r2(v)]));
    for (let i = 0; i < r.frameMs.length; i++) {
      if (r.frameMs[i] <= 20 || hitches.length >= 30) continue;
      const before = d[i - 1];
      const during = d[i];
      const heapDrop = before && d[i - 2] ? d[i - 2].heapMB - before.heapMB : 0;
      let cause = 'outside the game code (browser, compositor or OS): the frame before did little main-thread work';
      if (before && before.cpuMs > 12) {
        cause = `main thread busy in the frame before: ${r2(before.cpuMs)} ms (terrain ${r2(before.terrainMs)}, render ${r2(before.renderMs)}, ${before.uploads} uploads, ${before.newMeshes} new meshes)`;
      } else if (heapDrop > 2 || (before && during && before.heapMB - during.heapMB > 2)) {
        cause = 'garbage collection (the heap shrank sharply)';
      } else if (r.gpuMs.length && Math.max(...r.gpuMs.slice(Math.max(0, i - 3), i + 1)) > 14) {
        cause = 'GPU: a frame took over 14 ms of GPU time';
      }
      hitches.push({ pass: pass + 1, frame: i, ms: r2(r.frameMs[i]), cause, before: round(before), during: round(during) });
    }
    ff.push(...r.frameMs);
    fGpu.push(...r.gpuMs);
    fDraws.push(...r.drawCalls);
    fTris.push(...r.triangles);
  }
  const fSorted = [...ff].sort((a, b) => b - a);
  const flight = {
    legs: FLIGHT.map((l) => `${l.altitude} m for ${l.seconds * scale} s`),
    passes: PASSES,
    worstPerPassMs: passWorst,
    frames: ff.length,
    avgFps: r2(1000 / mean(ff)),
    low1Fps: r2(1000 / mean(fSorted.slice(0, Math.max(1, Math.floor(ff.length / 100))))),
    worstFrameMs: r2(fSorted[0]),
    framesOver20Ms: ff.filter((v) => v > 20).length,
    avgGpuMs: r2(mean(fGpu)),
    maxDrawCalls: Math.max(...fDraws),
    maxTriangles: Math.max(...fTris),
    hitches,
  };

  const frames = rec.frameMs;
  const sorted = [...frames].sort((a, b) => b - a);
  const worst1 = sorted.slice(0, Math.max(1, Math.floor(frames.length / 100)));
  const avgMs = mean(frames);
  const result = {
    step: STEP,
    date: new Date().toISOString(),
    representative: !launched.fallback,
    browser: launched.fallback ? 'Playwright Chromium (software fallback)' : 'Installed Chrome (headed)',
    viewport: `${VIEWPORT.width} x ${VIEWPORT.height}`,
    canvas: perf.resolution,
    gpu: perf.gpu,
    gpuInfo: perf.gpuInfo,
    backend: perf.backend,
    standIns: perf.standIns,
    frames: frames.length,
    seconds: RECORD_MS / 1000,
    avgFps: r2(1000 / avgMs),
    low1Fps: r2(1000 / mean(worst1)),
    avgFrameMs: r2(avgMs),
    worstFrameMs: r2(sorted[0]),
    avgGpuMs: r2(mean(rec.gpuMs)),
    drawCalls: Math.round(mean(rec.drawCalls)),
    triangles: Math.round(mean(rec.triangles)),
    shadowDrawCalls: Math.round(mean(rec.shadowDraws)),
    shadowTriangles: Math.round(mean(rec.shadowTriangles)),
    textureCost,
    fxCost,
    seaCost,
    treeCost,
    groundCost,
    hutCost,
    kinCost,
    callerCost,
    warriorCost,
    flight,
    budget: perf.budget.map((p) => ({ part: p.name, targetMs: p.targetMs, measuredMs: r2(p.measuredMs) })),
    consoleErrors: errors.slice(0, 20),
  };

  mkdirSync('docs/perf', { recursive: true });
  const out = `docs/perf/${STEP}.json`;
  writeFileSync(out, JSON.stringify(result, null, 2) + '\n');

  const rows = [
    ['GPU', result.gpu],
    ['Backend', result.backend],
    ['Canvas', result.canvas],
    ['Stand-ins', result.standIns],
    ['Average FPS', result.avgFps],
    ['1% low FPS', result.low1Fps],
    ['Average frame ms', result.avgFrameMs],
    ['Worst frame ms', result.worstFrameMs],
    ['Average GPU ms', result.avgGpuMs ?? 'n/a'],
    ['Draw calls (main view)', result.drawCalls],
    ['Triangles (main view)', result.triangles.toLocaleString('en-GB')],
    ['Shadow + prepass draws', result.shadowDrawCalls],
    ['Shadow + prepass tris', result.shadowTriangles.toLocaleString('en-GB')],
    ['Ground textures GPU ms', textureCost.gpuMsForTextures ?? `n/a (frame ms ${textureCost.texturedFrameMs} textured vs ${textureCost.untexturedFrameMs} plain)`],
    ['Shadows GPU ms', fxCost.shadowsGpuMs ?? 'n/a'],
    ['AO, haze, bloom, grade GPU ms', fxCost.effectsGpuMs ?? 'n/a'],
    ['Sea GPU ms (coast, 40 m)', seaCost.seaGpuMs ?? 'n/a'],
    ...Object.entries(treeCost).map(([k, t]) => [`Trees GPU ms (${k})`, `${t.treesGpuMs ?? 'n/a'} (shadows ${t.treeShadowsGpuMs ?? 'n/a'}; ${t.nearTrees} near, ${t.midTrees} mid; all on ${t.allOnGpuMs})`]),
    ...Object.entries(groundCost).map(([k, t]) => [`Grass / plants / rocks / cliffs GPU ms (${k})`, `${t.grassGpuMs} / ${t.plantsGpuMs} / ${t.rocksGpuMs} / ${t.cliffsGpuMs} (all on ${t.allOnGpuMs})`]),
    ...Object.entries(hutCost).map(([k, t]) => [`Huts GPU ms (${k})`, `${t.hutsGpuMs ?? 'n/a'} (${t.huts} Huts, ${t.hutDraws} draws, ${t.hutTriangles.toLocaleString('en-GB')} tris; all on ${t.allOnGpuMs}; view ${t.drawCalls} draws, ${t.triangles.toLocaleString('en-GB')} tris)`]),
    ...Object.entries(kinCost).map(([k, t]) => [`Kin (${k})`, `GPU ${t.kinGpuMs ?? 'n/a'} ms of ${t.allOnGpuMs}; worst frame ${t.worstFrameMs} ms; ${t.kin} Kin: close ${t.closeIk} IK + ${t.close}, mid ${t.mid}, far ${t.far}, stand-ins ${t.standIns}; ${t.kinDraws} draws, ${t.kinTriangles.toLocaleString('en-GB')} tris; CPU anim ${t.animCpuMsPerFrame} ms/frame (pose+IK ${t.poseIkCpuMs}, ragdolls ${t.ragdollCpuMs} with ${t.ragdollsMax} at most, effects ${t.fxCpuMs}), steering ${t.steerCpuMsPerTick} ms/tick`]),
    ['Flight: worst ms', `${flight.worstFrameMs} (${flight.framesOver20Ms} of ${flight.frames} frames over 20 ms)`],
    ['Flight: worst per pass', flight.worstPerPassMs.join(', ') + ' ms'],
    ['Flight: avg / 1% low FPS', `${flight.avgFps} / ${flight.low1Fps}`],
    ['Flight: max draws, tris', `${flight.maxDrawCalls}, ${flight.maxTriangles.toLocaleString('en-GB')}`],
  ];
  console.log(`\nSpeed check ${STEP} (${result.frames} frames over ${result.seconds} s)`);
  for (const [k, v] of rows) console.log(`  ${k.padEnd(25)} ${v}`);
  console.log('\n  Budget part               measured / target ms');
  for (const b of result.budget) console.log(`  ${b.part.padEnd(26)} ${String(b.measuredMs ?? '-').padStart(6)} / ${b.targetMs}`);
  if (flight.hitches.length) {
    console.log(`\n  Frames over 20 ms while flying (${flight.hitches.length}):`);
    for (const h of flight.hitches) console.log(`    pass ${h.pass}, ${h.ms} ms at ${h.during?.altitude ?? '?'} m: ${h.cause}`);
  }
  console.log(`\nSaved ${out}`);
  if (launched.fallback) console.log('NOTE: software fallback browser, not the speed-test PC. Run `npm run perf` on the RTX PC.');
  printWrongGpuWarning(perf);
  if (errors.length) console.log(`Console messages (${errors.length}):\n  ${errors.slice(0, 5).join('\n  ')}`);
} finally {
  // A software GPU in the middle of a long frame can stall close(): give up after 20 s.
  await Promise.race([browser?.close(), sleep(20000)]);
  preview.kill();
}
// The browser may still be shutting down; the files are written.
process.exit(0);
