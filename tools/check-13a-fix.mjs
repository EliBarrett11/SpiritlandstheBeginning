// npm run check:13a-fix (step 13a-fix): selecting lodges and training, end to end in the browser, with the shots.
// Run after `npm run build` (the npm script does both). ONLY=clicks,train,shots,video runs a subset.
//  - clicks: each finished lodge left-clicked on its roof, walls and door at the closest, mid and a far zoom from three
//    headings (real mouse clicks): its panel must open.
//  - train: for each lodge, 6 Kin selected and the lodge's roof right-clicked: 1 goes in, 5 wait round the walls.
//    The hover over it with Kin selected shows the Train cursor and label.
//  - shots (docs/shots/${STEP}/, default step-13a-fix): panel-roof-click.png, queue-<lodge>.png, hover-train.png.
//  - video: video-train-queue.webm (~15 s): Kin selected, the lodge right-clicked, the ring forms, one goes in, one
//    comes out a warrior and the ring moves up.
// Exits 1 if a check fails.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { BASE_URL, launchBrowser, printWrongGpuWarning, startPreview, VIEWPORT } from './launch.mjs';

const STEP = process.env.STEP || 'step-13a-fix';
const dir = `docs/shots/${STEP}`;
mkdirSync(dir, { recursive: true });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (k) => !only || only.includes(k);
const NAMES = { 4: 'shieldbearer', 5: 'emberthrower', 6: 'truthsinger', 7: 'shade' };
const TITLES = { 4: 'Shieldbearer lodge', 5: 'Emberthrower lodge', 6: 'Truthsinger lodge', 7: 'Shade lodge' };
/** Each lodge's roof middle, a side wall, the back wall and the door (m in its frame: across, up, along to the door). */
const PARTS = {
  4: { roof: [-0.95, 4.3, -0.2], wall: [1.5, 1.2, -1], back: [-0.95, 1.2, -3.9], door: [-0.95, 1.0, 2.0] },
  5: { roof: [-0.45, 3.2, -0.2], wall: [2.5, 0.9, -0.2], back: [-0.45, 0.9, -3.1], door: [-0.45, 0.9, 2.75] },
  6: { roof: [0, 4.4, -0.35], wall: [2.9, 1.0, -0.35], back: [0, 1.0, -3.3], door: [0, 0.9, 2.65] },
  7: { roof: [0, 1.6, -0.45], wall: [2.4, 0.9, -0.45], back: [0, 0.9, -2.5], door: [0, 0.6, 2.0] },
};
const failures = [];
const report = { clicks: {}, train: {}, hover: {} };

const settle = async (page, extra = 800) => {
  const t0 = Date.now();
  let calm = 0;
  while (Date.now() - t0 < 60000 && calm < 3) {
    await sleep(500);
    calm = (await page.evaluate(() => window.__game.terrainPending())) === 0 ? calm + 1 : 0;
  }
  await sleep(extra);
};

/** A point of a lodge's frame (x across, y up over its ground, z towards the door, m): its direction and height over the sea. */
const lodgePoint = async (page, l, [x, y, z]) => {
  const R = 200;
  const up = l.dir, f = l.fwd;
  const s = [up[1] * f[2] - up[2] * f[1], up[2] * f[0] - up[0] * f[2], up[0] * f[1] - up[1] * f[0]];
  const d = up.map((c, k) => c + (f[k] * z + s[k] * x) / R);
  const ground = await page.evaluate((dd) => window.__game.trees.canopyAt(dd).ground, l.dir);
  return { d, h: ground + y };
};
const screenOf = async (page, l, p) => {
  const q = await lodgePoint(page, l, p);
  return page.evaluate(({ d, h }) => window.__game.project(d, h), q);
};
const onScreen = (p) => p.facing && p.x > 20 && p.y > 20 && p.x < VIEWPORT.width - 20 && p.y < VIEWPORT.height - 260;

/** A view of a lodge: the camera `altitude` m up looking at its middle from `heading` (deg round from the door side). */
const viewLodge = (page, l, altitude, heading, ahead = 0) =>
  page.evaluate(({ l, altitude, heading, ahead }) => {
    const R = 200;
    const up = l.dir, f = l.fwd;
    const s = [up[1] * f[2] - up[2] * f[1], up[2] * f[0] - up[0] * f[2], up[0] * f[1] - up[1] * f[0]];
    const a = (heading * Math.PI) / 180;
    // Looking from the door side (heading 0) towards the back, turned round the lodge by `heading`.
    const look = f.map((c, k) => -(c * Math.cos(a) + s[k] * Math.sin(a)));
    const p = up.map((c, k) => c - (look[k] * ahead) / R);
    const n = Math.hypot(...p);
    const centre = p.map((c) => c / n);
    const toward = centre.map((c, k) => c + look[k] * 0.05);
    window.__game.setView({ dir: centre, toward, altitude });
  }, { l, altitude, heading, ahead });

const clearSel = (page) => page.evaluate(() => {
  window.__game.village.war.select([]);
  window.__game.village.selectHut(-1);
});

/** The player's village lived in, Kin enough for every line, the four lodges finished round it. */
async function village(page) {
  await page.evaluate(() => {
    const g = window.__game;
    g.setClock(15.5, 0);
    g.village.setup(0, 6, 0, 0);
    g.kin.issue({ kind: 'spawnKin', village: 0, count: 70, wander: true });
  });
  await settle(page, 1200);
  await page.evaluate(() => window.__game.village.placeLodges(true));
  await sleep(600);
  await page.evaluate(() => window.__game.village.snapHuts());
  return page.evaluate(() => window.__game.village.war.lodges());
}

/** Ids of the n idle Kin (not in a line) nearest a lodge. */
const nearestKin = (page, l, n) =>
  page.evaluate(({ l, n }) => {
    const us = window.__game.village.war.units().filter((u) => u.role === 0 && u.order !== 8);
    const d = (u) => {
      const m = Math.hypot(...u.p);
      return Math.hypot(...u.p.map((x, k) => x / m - l.dir[k]));
    };
    return us.sort((a, b) => d(a) - d(b)).slice(0, n).map((u) => u.id);
  }, { l, n });

/** A lodge's line now: who is inside, who waits, and where (m from the lodge's middle; walking or not). */
const lineOf = (page, l) =>
  page.evaluate((l) => {
    const g = window.__game;
    const s = g.village.war.lodges().find((x) => x.id === l.id);
    const us = new Map(g.village.war.units().map((u) => [u.id, u]));
    return s.line.map((id) => {
      const u = us.get(id);
      const m = Math.hypot(...u.p);
      const ang = Math.acos(Math.min(1, u.p.reduce((a, x, k) => a + (x / m) * l.dir[k], 0)));
      return { id, inside: u.inside, walking: u.walking, m: ang * 200, role: u.role };
    });
  }, l);

/** Draws the canvas's cursor (CSS cursors are not in screenshots) at a point, for a shot. */
const showCursor = (page, x, y) =>
  page.evaluate(({ x, y }) => {
    const c = getComputedStyle(document.querySelector('canvas')).cursor;
    const m = c.match(/url\("?(.*?)"?\)\s*(\d+)\s+(\d+)/);
    document.getElementById('shot-cursor')?.remove();
    if (!m) return c;
    const img = document.createElement('img');
    img.id = 'shot-cursor';
    img.src = m[1];
    Object.assign(img.style, { position: 'fixed', left: `${x - +m[2]}px`, top: `${y - +m[3]}px`, width: '32px', height: '32px', zIndex: 99, pointerEvents: 'none' });
    document.body.append(img);
    return 'drawn';
  }, { x, y });

const FFMPEG = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', 'ffmpeg-1013', 'ffmpeg-win64.exe');
const CLIP_S = 15;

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

const preview = await startPreview();
let browser;
try {
  ({ browser } = await launchBrowser());
  const gpuPage = await browser.newPage();
  await gpuPage.goto(`${BASE_URL}?perf=0`);
  await gpuPage.waitForFunction(() => window.__perf?.gpu, null, { timeout: 120000 }).catch(() => {});
  printWrongGpuWarning(await gpuPage.evaluate(() => window.__perf ?? {}));
  await gpuPage.close();

  if (want('clicks') || want('train') || want('shots')) {
    const { page, close } = await open(browser, 'start=match&village=small&perf=0&edge=0');
    const lodges = await village(page);
    if (lodges.length !== 4 || !lodges.every((l) => l.ready)) failures.push(`lodges: ${JSON.stringify(lodges.map((l) => [l.type, l.ready]))}`);

    // ---- Left-clicks on every part of every lodge, three zooms, three headings ----
    if (want('clicks')) {
      for (const l of lodges) {
        const r = (report.clicks[NAMES[l.type]] = { ok: 0, of: 0, misses: [] });
        for (const [zoom, alt] of [['closest', 10], ['mid', 35], ['far', 80]])
          for (const heading of [0, 120, 240]) {
            await viewLodge(page, l, alt, heading);
            await sleep(700);
            for (const [part, p] of Object.entries(PARTS[l.type])) {
              const s = await screenOf(page, l, p);
              if (!onScreen(s)) continue;
              await clearSel(page);
              await page.mouse.move(s.x, s.y);
              await page.mouse.click(s.x, s.y);
              await sleep(260);
              const got = await page.evaluate(() => {
                const el = document.querySelector('.hut-sel');
                return { hut: window.__game.kin.selectedHut(), kin: window.__game.kin.selectedIds().length, shown: !!el && getComputedStyle(el).display !== 'none', title: el?.querySelector('.hud-count')?.textContent ?? '' };
              });
              r.of++;
              if (got.hut === l.id && got.shown && got.title.includes(TITLES[l.type])) r.ok++;
              else r.misses.push({ zoom, heading, part, ...got });
            }
          }
        console.log(`clicks ${NAMES[l.type]}: panel opened ${r.ok}/${r.of}${r.misses.length ? ` misses ${JSON.stringify(r.misses)}` : ''}`);
        // Every click must open the panel, but a Kin standing exactly under the cursor may take one (it is on the Kin).
        const stolen = r.misses.filter((m) => m.kin > 0).length;
        if (r.ok + stolen < r.of || r.ok < r.of * 0.9) failures.push(`clicks ${NAMES[l.type]}: ${r.ok}/${r.of}`);
      }
      await clearSel(page);
    }

    // ---- The roof clicked at mid zoom: the panel (shot) ----
    const shield = lodges.find((l) => l.type === 4);
    if (want('shots')) {
      await viewLodge(page, shield, 22, 25, 1.5);
      await settle(page, 600);
      await clearSel(page);
      const s = await screenOf(page, shield, PARTS[4].roof);
      await page.mouse.click(s.x, s.y);
      await sleep(700);
      await page.screenshot({ path: `${dir}/panel-roof-click.png` });
      console.log(`Saved ${dir}/panel-roof-click.png`);
      await clearSel(page);
    }

    // ---- Select 6 Kin, right-click the roof: 1 in, 5 round the walls (each lodge); the hover shows Train ----
    if (want('train')) {
      for (const l of lodges) {
        await viewLodge(page, l, 28, 0, 2);
        await settle(page, 300);
        const ids = await nearestKin(page, l, 6);
        await page.evaluate((ids) => window.__game.village.war.select(ids), ids);
        const s = await screenOf(page, l, PARTS[l.type].roof);
        await page.mouse.move(s.x, s.y);
        await sleep(400);
        const hover = await page.evaluate(() => {
          const t = document.querySelector('.order-tag');
          return { tag: t && getComputedStyle(t).display !== 'none' ? t.textContent : '', cursor: getComputedStyle(document.querySelector('canvas')).cursor.slice(0, 40) };
        });
        // The picker's cost (the budget overlay's rolling average after 1.5 s over the lodge: the very first pick also
        // works out every building's box once).
        await page.mouse.move(s.x + 2, s.y);
        await sleep(1500);
        hover.pickMs = await page.evaluate(() => window.__perf.budget.find((b) => b.name === 'building-pick')?.measuredMs ?? null);
        if (!(hover.pickMs < 0.1)) failures.push(`picker cost ${hover.pickMs} ms`);
        report.hover[NAMES[l.type]] = hover;
        if (hover.tag !== 'Train' || !hover.cursor.includes('data:image')) failures.push(`hover ${NAMES[l.type]}: ${JSON.stringify(hover)}`);
        await page.mouse.click(s.x, s.y, { button: 'right' });
        await page.evaluate(() => window.__game.village.setSpeed(3));
        let line = [];
        for (let k = 0; k < 80; k++) {
          await sleep(250);
          line = await lineOf(page, l);
          if (line.length === 6 && line[0].inside && line.slice(1).every((u) => !u.walking)) break;
        }
        await page.evaluate(() => window.__game.village.setSpeed(1));
        const waiting = line.filter((u) => !u.inside);
        const ring = waiting.every((u) => u.m > 4.6 && u.m < 8.2);
        report.train[NAMES[l.type]] = { joined: line.length, inside: line.filter((u) => u.inside).length, waiting: waiting.map((u) => +u.m.toFixed(2)), ring };
        console.log(`train ${NAMES[l.type]}: ${JSON.stringify(report.train[NAMES[l.type]])} hover ${JSON.stringify(hover)}`);
        if (line.length !== 6 || line.filter((u) => u.inside).length !== 1 || waiting.length !== 5 || !ring) failures.push(`train ${NAMES[l.type]}: ${JSON.stringify(report.train[NAMES[l.type]])}`);
        await clearSel(page);
      }
    }

    // ---- Shots: a ring round each lodge; the hover with the Train cursor ----
    if (want('shots')) {
      // Fuller lines (one ring about half way round) for the shots.
      await page.evaluate((ls) => { for (const l of ls) window.__game.kin.issue({ kind: 'trainCall', lodge: l.id, count: 12 }); }, lodges);
      await page.evaluate(() => window.__game.village.setSpeed(4));
      await sleep(9000);
      await page.evaluate(() => window.__game.village.setSpeed(1));
      for (const l of lodges) {
        await viewLodge(page, l, 20, 35, 1);
        await settle(page, 1500);
        await page.screenshot({ path: `${dir}/queue-${NAMES[l.type]}.png` });
        console.log(`Saved ${dir}/queue-${NAMES[l.type]}.png`);
      }
      // The hover: a new lodge view, Kin selected, the cursor over the Emberthrower lodge's roof.
      const ember = lodges.find((l) => l.type === 5);
      await viewLodge(page, ember, 24, 300, 1);
      await settle(page, 800);
      const ids = await nearestKin(page, ember, 4);
      await page.evaluate((ids) => window.__game.village.war.select(ids), ids);
      const s = await screenOf(page, ember, PARTS[5].roof);
      await page.mouse.move(s.x - 5, s.y);
      await page.mouse.move(s.x, s.y);
      await sleep(600);
      const c = await showCursor(page, s.x, s.y);
      await page.screenshot({ path: `${dir}/hover-train.png` });
      await page.evaluate(() => document.getElementById('shot-cursor')?.remove());
      console.log(`Saved ${dir}/hover-train.png (cursor ${c})`);
      await clearSel(page);
    }
    await close();
  }

  // ---- Video ----
  if (want('video')) {
    const { page, close, mark } = await open(browser, 'start=match&village=small&perf=0&edge=0', 'video-train-queue.webm');
    const lodges = await village(page);
    const l = lodges.find((x) => x.type === 4);
    await viewLodge(page, l, 17, 30, 2);
    await settle(page, 1500);
    const ids = await nearestKin(page, l, 9);
    mark();
    await sleep(800);
    await page.evaluate((ids) => window.__game.village.war.select(ids), ids);
    await sleep(900);
    const s = await screenOf(page, l, PARTS[4].roof);
    await page.mouse.move(s.x - 30, s.y + 20);
    await page.mouse.move(s.x, s.y, { steps: 8 });
    await sleep(700);
    await page.mouse.click(s.x, s.y, { button: 'right' });
    await sleep(400);
    await page.evaluate(() => window.__game.village.war.select([]));
    // The rules at 2x: the ring forms, the first trains (12 s, 6 here), comes out, the ring moves up.
    await page.evaluate(() => window.__game.village.setSpeed(2));
    await sleep(CLIP_S * 1000);
    await page.evaluate(() => window.__game.village.setSpeed(1));
    const made = await page.evaluate((id) => window.__game.village.war.lodges().find((x) => x.id === id).made, l.id);
    console.log(`video: ${made} trained in the clip`);
    if (made < 1) failures.push('video: no warrior came out');
    await close();
  }
} finally {
  await browser?.close();
  preview.kill();
}
writeFileSync(`${dir}/check.json`, JSON.stringify({ failures, ...report }, null, 2));
console.log(failures.length ? `FAILED:\n  ${failures.join('\n  ')}` : 'All 13a-fix browser checks passed.');
process.exit(failures.length ? 1 : 0);
