// npm run shots:9b (step 9b): placing and building Huts, growth and births. Stills at 2560 x 1440: the ghost valid
// and invalid, levelling, each stage with its builders, small / medium / large Huts lived in, the Hut panel, the
// portrait, the village at 40 Kin by day and at 21:00 (played from the match start by a scripted player). Videos
// (~15 s, 1280 x 720): a Hut built, a Hut growing, a birth, 12 minutes of the village from the match start.
// ONLY=ghost,stages,sizes,panel,portrait,vbuild,vgrow,vbirth,village runs a subset. Run after `npm run build`.
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, openGame, startPreview } from './launch.mjs';

const STEP = process.env.STEP || 'step-09b';
const dir = `docs/shots/${STEP}`;
mkdirSync(dir, { recursive: true });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (k) => !only || only.includes(k);

const preview = await startPreview();
let browser;
try {
  ({ browser } = await launchBrowser());
  const open = async () => {
    const { page, errors } = await openGame(browser, 'perf=0&start=match&village=small&edge=0');
    await page.addStyleTag({ content: '.perf-overlay, .hut-help, .debug-keys { display: none !important; }' });
    await page.evaluate(() => window.__game.setClock(15.5, 0));
    await sleep(1500);
    return { page, errors };
  };
  let { page, errors } = await open();
  const settle = async (extra = 1500) => {
    for (let i = 0; i < 60 && (await page.evaluate(() => window.__game.terrainPending())) > 0; i++) await sleep(500);
    await sleep(extra);
  };
  const shot = async (name) => {
    await page.screenshot({ path: `${dir}/${name}.png` });
    console.log(`Saved ${dir}/${name}.png`);
  };
  const rec = async (name, during) => {
    await page.screencast.start({ path: `${dir}/${name}.webm`, size: { width: 1280, height: 720 }, fps: 30 });
    await during();
    await page.screencast.stop();
    console.log(`Saved ${dir}/${name}.webm`);
  };
  const state = () => page.evaluate(() => window.__game.village.state());
  const hut = async (id) => (await state()).huts.find((h) => h.id === id);
  /** Runs rules ticks (fast) until test(hut) is true (or max ticks). */
  const skipUntil = async (id, test, max = 4000, step = 20) => {
    for (let n = 0; n < max; n += step) {
      const h = await hut(id);
      if (h && test(h)) return true;
      await page.evaluate((s) => window.__game.wood.skip(s), step);
    }
    return false;
  };
  /** A view of a Hut (direction) from `back` m out along its door side and `side` m across, at an altitude. */
  const viewHut = async (h, altitude, back = 12, side = 4) => {
    await page.evaluate(({ h, altitude, back, side }) => {
      const g = window.__game;
      const R = 200;
      const up = h.dir;
      const f = g.huts.list().find((b) => b.id === h.id);
      const z = f ? f.fwd : [1, 0, 0];
      const x = [up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]];
      const p = up.map((c, k) => c + (z[k] * back + x[k] * side) / R);
      const n = Math.hypot(...p);
      g.setView({ dir: p.map((v) => v / n), toward: up, altitude });
    }, { h, altitude, back, side });
  };
  const own = () => page.evaluate(() => window.__game.wood.own());

  // A plot for the stages: the nearest valid one, 6 builders, wood on the woodpile.
  const newSite = async (builders = 6, wood = 10) => {
    const ids = await own();
    const id = await page.evaluate(({ ids, builders, wood }) => {
      const g = window.__game;
      g.village.addWood(0, wood);
      const p = g.village.findPlots(0, 1, 8, 7)[0];
      const before = new Set(g.village.state().huts.map((h) => h.id));
      g.village.place(0, p, ids.slice(0, builders));
      return [...before];
    }, { ids, builders, wood });
    await page.evaluate(() => window.__game.wood.skip(2));
    const st = await state();
    return st.huts.find((h) => !id.includes(h.id));
  };

  if (want('ghost')) {
    const h = (await state()).huts[0];
    await viewHut(h, 30, 22, 6);
    await settle();
    await page.evaluate(() => window.__game.village.startPlacing(2));
    // Valid: open ground beside the village; invalid: over an existing Hut.
    const plot = await page.evaluate(() => window.__game.village.findPlots(0, 1, 8, 7)[0]);
    const scr = await page.evaluate(({ plot, h }) => {
      const g = window.__game;
      const hs = g.huts.list().find((b) => b.id === h.id);
      return { hut: g.project(hs.dir, 0.2) };
    }, { plot, h });
    // Search the screen for a spot the ghost calls valid.
    let ok = null;
    for (let y = 500; y < 1200 && !ok; y += 60)
      for (let x = 500; x < 2100 && !ok; x += 80) {
        await page.mouse.move(x, y);
        await sleep(40);
        const gh = await page.evaluate(() => window.__game.village.ghost());
        if (gh?.result === 'ok') ok = [x, y];
      }
    if (ok) {
      await page.mouse.move(ok[0], ok[1]);
      await sleep(600);
      await shot('ghost-valid');
    }
    await page.mouse.move(scr.hut.x, scr.hut.y);
    await sleep(600);
    await shot('ghost-invalid');
    await page.evaluate(() => window.__game.village.stopPlacing());
  }

  if (want('stages') || want('vbuild')) {
    const s = await newSite(6, 10);
    console.log('site', s.id);
    await viewHut(s, 10, 13, 5);
    await settle(500);
    if (want('vbuild')) {
      // ~15 s of the build: levelling, then the stages (the rules run a little faster between the frames).
      await rec('video-build-hut', async () => {
        for (let i = 0; i < 30; i++) {
          await page.evaluate(() => window.__game.wood.skip(12));
          await sleep(500);
        }
      });
    }
    if (want('stages')) {
      if (!want('vbuild')) {
        await skipUntil(s.id, (h) => h.levelStep >= 1 && h.levelStep < 4, 1200, 5);
        await sleep(2500);
        await shot('levelling');
      }
      for (const [name, p] of [['stage-footings', 60], ['stage-frame', 330], ['stage-walls', 600], ['stage-roof', 850]]) {
        await skipUntil(s.id, (h) => h.progress >= p, 3000, 5);
        await sleep(2500);
        await shot(name);
      }
      await skipUntil(s.id, (h) => h.progress >= 1000, 3000, 10);
    }
  }

  if (want('panel') || want('portrait')) {
    const st = await state();
    const h = st.huts.find((x) => x.residents > 0) ?? st.huts[0];
    await viewHut(h, 16, 16, 7);
    await settle();
    if (want('panel')) {
      await page.evaluate((id) => window.__game.village.selectHut(id), h.id);
      await sleep(1200);
      await shot('hut-panel');
      await page.evaluate(() => window.__game.village.selectHut(-1));
    }
    if (want('portrait')) {
      const ids = await own();
      await page.evaluate((id) => window.__game.kin.select([id]), ids[3]);
      await sleep(1500);
      await page.screenshot({ path: `${dir}/portrait.png`, clip: { x: 760, y: 1180, width: 1040, height: 260 } });
      console.log(`Saved ${dir}/portrait.png`);
      await page.evaluate(() => window.__game.kin.select([]));
    }
  }

  if (want('sizes') || want('vgrow') || want('vbirth')) {
    // Growth: the start Huts are full; with wood, one grows after a minute full, then on to large.
    await page.evaluate(() => window.__game.village.addWood(0, 30));
    const st = await state();
    const first = st.huts.find((h) => h.village === 0 && h.progress >= 1000 && h.size === 0 && h.fromSize < 0);
    if (want('sizes')) {
      await viewHut(first, 9, 14, 6);
      await settle();
      await shot('hut-small');
    }
    if (want('vbirth')) {
      // A birth: close to the door of a full Hut whose next Kin is due.
      const full = (await state()).huts.find((h) => h.village === 0 && h.cap > 0 && h.residents >= h.cap) ?? first;
      await skipUntil(full.id, (h) => h.birthT >= 900000, 800, 10);
      await viewHut(full, 2, 8, 2.5);
      await settle(800);
      await rec('video-birth', () => sleep(14000));
    }
    const growId = first.id;
    await skipUntil(growId, (h) => h.fromSize === 0, 2000, 25);
    if (want('vgrow')) {
      await viewHut(first, 10, 14, 6);
      await settle(500);
      await rec('video-grow', async () => {
        for (let i = 0; i < 30; i++) {
          await page.evaluate(() => window.__game.wood.skip(14));
          await sleep(500);
        }
      });
    }
    await skipUntil(growId, (h) => h.size === 1 && h.fromSize < 0, 3000, 25);
    if (want('sizes')) {
      await skipUntil(growId, (h) => h.residents >= 7, 1500, 25);
      await viewHut(first, 10, 15, 6);
      await page.evaluate(() => window.__game.village.snapHuts());
      await sleep(3000);
      await shot('hut-medium');
      await page.evaluate(() => window.__game.village.addWood(0, 10));
      await skipUntil(growId, (h) => h.size === 2 && h.fromSize < 0, 5000, 25);
      await skipUntil(growId, (h) => h.residents >= 8, 1500, 25);
      await viewHut(first, 12, 17, 7);
      await page.evaluate(() => window.__game.village.snapHuts());
      await sleep(3000);
      await shot('hut-large');
    }
  }

  if (want('village')) {
    // A fresh match: a scripted player (six choppers, a new plot whenever housing runs short) for 12 minutes,
    // recorded as ~15 s; then the village at 40 Kin by day and at 21:00.
    await page.close();
    ({ page, errors } = await open());
    await page.evaluate(() => window.__game.setView({ dir: window.__game.villages[0], altitude: 55, heading: 20 }));
    await settle();
    const play = (ticks) => page.evaluate((ticks) => {
      const g = window.__game;
      for (let t = 0; t < ticks; t += 50) {
        const work = g.wood.work();
        const chopping = work.filter((u) => u.order === 5).length;
        const idle = work.filter((u) => (u.order === 2 || u.order === 0) && !u.log);
        if (chopping < 6 && idle.length) {
          const pile = g.wood.state().piles.find((p) => p.village === 0);
          const tr = g.wood.treesNear(pile.dir, 120);
          if (tr.length) g.wood.chop(idle.slice(0, 6 - chopping).map((u) => u.id), tr[0][0]);
        }
        const st = g.village.state();
        const openSites = st.huts.filter((h) => h.village === 0 && h.kin === 1 && h.progress < 1000 && h.fromSize < 0).length;
        if (openSites < 1 && st.housing[0] - st.kin[0] < 4) {
          const p = g.village.findPlots(0, 1, 6, 7)[0];
          if (p) g.village.place(0, p, []);
        }
        g.wood.skip(50);
      }
      const st = g.village.state();
      return { tick: st.tick, kin: st.kin[0], housing: st.housing[0], wood: st.wood[0] };
    }, ticks);
    const curve = [];
    await rec('video-village-12min', async () => {
      for (let k = 0; k < 24; k++) {
        curve.push(await play(300));
        await sleep(300);
      }
    });
    console.log('[village] curve (every 30 s):', JSON.stringify(curve));
    let st = await state();
    for (let k = 0; k < 10 && st.kin[0] < 40; k++) {
      curve.push(await play(300));
      st = await state();
    }
    console.log('[village] kin', st.kin[0], 'housing', st.housing[0]);
    await page.evaluate(() => window.__game.setView({ dir: window.__game.villages[0], altitude: 60, heading: 20 }));
    await settle(3000);
    await shot('village-40-day');
    await page.evaluate(() => window.__game.setClock(21, 0));
    await sleep(8000);
    await shot('village-40-2100');
  }
  console.log('errors', errors.slice(0, 10));
} finally {
  await browser?.close();
  preview.kill();
}
