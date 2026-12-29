// npm run shots:12b (step 12b): Kin know what to do. Run after `npm run build` (shots:12b does both).
// ONLY=video,panels runs a subset. Writes docs/shots/${STEP}/ (step-12b):
//  - video-kin-work.webm (~20 s, sped up): the match start, 3 Hut plots and a Shieldbearer lodge placed with no Kin
//    chosen and only 5 wood; no orders after that: the Kin chop, fetch and finish them all on their own.
//  - panel-site-*.png: the site panel's work line (waiting for wood with logs on the way, building, repairing).
//  - panel-kin-*.png: the Kin panel's job line (fetching wood for a site, chopping for a site, building).
//  - overview.png: the village mid-way, from above.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { BASE_URL, launchBrowser, printWrongGpuWarning, startPreview, VIEWPORT } from './launch.mjs';

const STEP = process.env.STEP || 'step-12b';
const dir = `docs/shots/${STEP}`;
mkdirSync(dir, { recursive: true });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (k) => !only || only.includes(k);
const FFMPEG = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', 'ffmpeg-1013', 'ffmpeg-win64.exe');
const CLIP_S = 20;
const LODGE_SHIELD = 4;

async function open(browser, query, video = null) {
  const vdir = `${dir}/.video`;
  if (video) rmSync(vdir, { recursive: true, force: true });
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, ...(video ? { recordVideo: { dir: vdir, size: { width: 1280, height: 720 } } } : {}) });
  const page = await context.newPage();
  const t0 = Date.now();
  let from = 0;
  const mark = () => {
    from = (Date.now() - t0) / 1000;
  };
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${m.type()}: ${m.text()}`);
  });
  await page.goto(`${BASE_URL}?${query}`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 400000 });
  const close = async () => {
    if (errors.length) console.log(`Console messages (${errors.length}):\n  ${errors.slice(0, 6).join('\n  ')}`);
    if (!video) return context.close();
    const vpath = await page.video().path();
    await context.close();
    execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', from.toFixed(2), '-i', vpath, '-t', String(CLIP_S), '-an', '-c:v', 'libvpx-vp9', '-b:v', '4M', '-deadline', 'realtime', '-cpu-used', '6', `${dir}/${video}`]);
    rmSync(vdir, { recursive: true, force: true });
    console.log(`Saved ${dir}/${video} (${CLIP_S} s from ${from.toFixed(1)} s)`);
  };
  return { page, close, mark };
}

const settle = async (page, extra = 800) => {
  const t0 = Date.now();
  let calm = 0;
  while (Date.now() - t0 < 60000 && calm < 3) {
    await sleep(500);
    calm = (await page.evaluate(() => window.__game.terrainPending())) === 0 ? calm + 1 : 0;
  }
  await sleep(extra);
};

/** Elliott's case in the game: 3 Hut plots and a Shieldbearer lodge with no Kin chosen, 5 wood (the match start). */
async function placeWork(page) {
  return page.evaluate((LODGE) => {
    const g = window.__game;
    g.setClock(10, 0);
    const v0 = g.villages[0];
    const plots = g.village.findPlots(0, 6, 6, 8);
    // The lodge on the first spot that takes a 3 x 3 plot, the Huts on the next three.
    let lodge = null;
    for (const p of plots)
      for (const f of [0, 2, 4, 6])
        if (!lodge && g.village.canPlace(0, p, f, LODGE) === 'ok') lodge = { ...p, facing: f };
    if (lodge) g.kin.issue({ kind: 'placeHut', village: 0, face: lodge.face, i: lodge.i, j: lodge.j, facing: lodge.facing, ids: [], type: LODGE });
    const huts = plots.filter((p) => !lodge || Math.max(Math.abs(p.i - lodge.i), Math.abs(p.j - lodge.j)) >= 8).slice(0, 3);
    for (const p of huts) g.village.place(0, p, []);
    return { v0, lodge: !!lodge, huts: huts.length };
  }, LODGE_SHIELD);
}

const preview = await startPreview();
let browser;
try {
  ({ browser } = await launchBrowser());
  const Q = 'start=match&village=small&edge=0';

  if (want('video')) {
    const { page, close, mark } = await open(browser, Q, 'video-kin-work.webm');
    const placed = await placeWork(page);
    console.log('placed', JSON.stringify(placed));
    await page.evaluate((v0) => window.__game.setView({ dir: v0, altitude: 62, heading: 20 }), placed.v0);
    await settle(page, 1000);
    mark();
    // The work (about 2 to 3 game minutes) in about 20 s: 6 times as fast.
    await page.evaluate(() => window.__game.village.setSpeed(6));
    const t0 = Date.now();
    while (Date.now() - t0 < (CLIP_S + 1) * 1000) {
      await sleep(4000);
      const w = await page.evaluate(() => window.__game.village.work());
      console.log(`  ${((Date.now() - t0) / 1000).toFixed(0)} s: ${w.sites.length} sites with work, ${w.self} on their own, ${w.carriers} carrying/chopping for sites, ${w.idle} idle`);
    }
    const left = await page.evaluate(() => window.__game.village.work().sites.filter((s) => s.open && s.type !== 0 || s.open && s.progress < 1000).length);
    console.log(`  sites still open at the end of the clip: ${left}`);
    await close();
  }

  if (want('panels')) {
    const { page, close } = await open(browser, Q);
    const placed = await placeWork(page);
    await page.evaluate((v0) => window.__game.setView({ dir: v0, altitude: 45, heading: 20 }), placed.v0);
    await settle(page);
    await page.evaluate(() => window.__game.village.setSpeed(4));
    const panel = async (name) => {
      await sleep(400);
      const el = page.locator('.hut-sel');
      if (await el.isVisible()) {
        await el.screenshot({ path: `${dir}/panel-site-${name}.png` });
        console.log(`  panel-site-${name}: ${(await el.innerText()).replace(/\s+/g, ' ').slice(0, 160)}`);
      }
    };
    const kinPanel = async (name, pick) => {
      const id = await page.evaluate((pick) => {
        const g = window.__game;
        const u = g.village.jobs().find((u) => (pick === 'fetch' ? (u.job === 7 || u.job === 4) && u.site : pick === 'chop' ? u.forSite && (u.job === 1 || u.job === 2) : u.order === 6 && u.job === 6));
        if (!u) return -1;
        g.village.selectHut(-1);
        g.kin.select([u.id]);
        return u.id;
      }, pick);
      if (id < 0) return false;
      await sleep(300);
      const el = page.locator('.hud-panel').first();
      await el.screenshot({ path: `${dir}/panel-kin-${name}.png` });
      console.log(`  panel-kin-${name}: ${(await page.locator('.hud-one').innerText()).trim()}`);
      return true;
    };
    const selectSite = (pred) => page.evaluate((pred) => {
      const g = window.__game;
      const s = g.village.work().sites.find(new Function('s', `return ${pred}`));
      if (!s) return false;
      g.kin.select([]);
      g.village.selectHut(s.id);
      return true;
    }, pred);
    const got = new Set();
    for (let k = 0; k < 120 && got.size < 6; k++) {
      await sleep(500);
      if (!got.has('waiting') && (await selectSite('s.open && s.incoming > 0 && s.siteWood === 0'))) { await panel('waiting'); got.add('waiting'); }
      if (!got.has('building') && (await selectSite('s.open && s.crew >= 2 && s.progress > 0'))) { await panel('building'); got.add('building'); }
      for (const j of ['fetch', 'chop', 'build']) if (!got.has(j) && (await kinPanel(j === 'build' ? 'building' : j === 'fetch' ? 'fetching' : 'chopping', j))) got.add(j);
      if (k === 10) await page.screenshot({ path: `${dir}/overview.png` });
    }
    // A repair: a finished Hut damaged twice, mended with wood the Kin fetch.
    const hurt = await page.evaluate(() => {
      const g = window.__game;
      const h = g.village.state().huts.find((h) => h.village === 0 && h.progress >= 1000 && h.fromSize < 0 && h.size === 0);
      if (h) { g.village.damage(h.id); g.village.damage(h.id); g.village.addWood(0, 6); }
      return h ? h.id : -1;
    });
    for (let k = 0; k < 120 && hurt >= 0; k++) {
      await sleep(500);
      if (await selectSite(`s.id === ${hurt} && !s.open && s.crew > 0 && s.siteWood > 0`)) { await panel('repairing'); break; }
    }
    const perf = await page.evaluate(() => window.__perf);
    printWrongGpuWarning(perf);
    console.log('GPU', perf.gpu, perf.backend);
    await close();
  }
} finally {
  await Promise.race([browser?.close(), sleep(20000)]);
  preview.kill();
}
process.exit(0);
